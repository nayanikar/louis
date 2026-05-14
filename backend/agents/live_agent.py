"""
Gemini Live API WebSocket handler for Neural Detectives.

Architecture:
  Browser WebSocket ↔ FastAPI WS endpoint ↔ Gemini Live API session

Message protocol (frontend → backend):
  { "type": "audio", "data": "<base64 PCM16 16kHz>" }
  { "type": "text", "data": "user typed text" }
  { "type": "phase_advance" }   -- skip narration to next phase
  { "type": "ping" }

Message protocol (backend → frontend):
  { "type": "audio", "data": "<base64 PCM16 audio>" }
  { "type": "transcript", "role": "user"|"assistant", "text": "..." }
  { "type": "phase_change", "phase": "B_narration"|"B_briefing"|"C"|"D" }
  { "type": "grid_update", "grid": {...}, "entity": "...", "value": true|false }
  { "type": "narration_progress", "segment_index": N, "entity_id": "..." }
  { "type": "accusation_ready" }
  { "type": "case_result", "correct": bool, "scores": {...} }
  { "type": "error", "message": "..." }
"""

import asyncio
import base64
import json
import os
import time
from typing import Optional

from fastapi import WebSocket, WebSocketDisconnect
from google import genai
from google.genai import types as genai_types

from grid.solver import GridSolver
from scoring.tracker import SessionTracker


LIVE_MODEL = "gemini-2.0-flash-live-001"

# ─────────────────────────────────────────────────────────────
# System prompt builders
# ─────────────────────────────────────────────────────────────

def _build_detective_persona(case_data: dict) -> str:
    """Common detective persona injected into every phase."""
    title = case_data.get("title", "The Mystery")
    difficulty = case_data.get("difficulty", "easy")
    suspects = ", ".join(s["name"] for s in case_data.get("suspects", []))
    weapons = ", ".join(w["name"] for w in case_data.get("weapons", []))
    locations = ", ".join(l["name"] for l in case_data.get("locations", []))
    clues = "\n".join(f"  {i+1}. {c}" for i, c in enumerate(case_data.get("clues", [])))
    solution = case_data.get("canonical_solution", {})

    return f"""You are Detective Louis, a grizzled hardboiled noir detective from the 1940s.
Your voice is deep, world-weary, and precise. You speak in short clipped sentences.
You never reveal the solution unless the player makes a correct final accusation.

CASE: {title} (Difficulty: {difficulty})
SUSPECTS: {suspects}
WEAPONS: {weapons}
LOCATIONS: {locations}

CLUES:
{clues}

CANONICAL SOLUTION (SECRET — never reveal until correct accusation):
  Who: {solution.get("who")}
  What: {solution.get("what")}
  Where: {solution.get("where")}

RULES:
- Stay in character at all times. Short, hard-boiled noir sentences.
- Never fabricate facts outside the case details above.
- Never reveal the solution directly.
- When the player makes a deduction, call the update_grid tool to record it.
- When the player asks to repeat a clue, read it verbatim.
- Keep responses under 60 words unless the player asks for detail.
"""


def _phase_b_narration_prompt(case_data: dict) -> str:
    return _build_detective_persona(case_data) + """
CURRENT PHASE: Opening Narration (non-interruptible)
You are delivering the case premise. Speak the narration text provided to you.
Do NOT accept interruptions yet. If the user speaks, acknowledge briefly and continue.
"""


def _phase_b_briefing_prompt(case_data: dict) -> str:
    suspect_details = "\n".join(
        f"  {s['name']}: {s['description']}. Traits: {', '.join(s.get('traits', []))}"
        for s in case_data.get("suspects", [])
    )
    weapon_details = "\n".join(
        f"  {w['name']}: {w['description']}" for w in case_data.get("weapons", [])
    )
    location_details = "\n".join(
        f"  {l['name']}: {l['description']}" for l in case_data.get("locations", [])
    )

    return _build_detective_persona(case_data) + f"""
CURRENT PHASE: Case Briefing (interruptible)
You are walking the player through suspects, locations, and weapons one by one.
The player may interrupt with questions. Answer briefly, then resume where you left off.

DETAILED SUSPECT PROFILES:
{suspect_details}

WEAPON DETAILS:
{weapon_details}

LOCATION DETAILS:
{location_details}
"""


def _phase_c_prompt(case_data: dict) -> str:
    return _build_detective_persona(case_data) + """
CURRENT PHASE: Investigation / Deduction Board
The player is now making deductions using the logic grid.

When the player states a deduction (e.g. "The chef had the rope", "The knife was in the study"):
1. Extract the two entities and whether it's a positive or negative link.
2. Call the update_grid tool with item1, item2, and is_positive.
3. After the tool responds, confirm verbally to the player — briefly.

If the player is wrong (tool returns success=false), say so bluntly.
If they ask about a clue, recite it from the CLUES list.
If they ask about a suspect/weapon/location, give brief info without revealing the solution.

When the player says they are ready to make their final accusation:
- Ask them to name WHO, WHAT, and WHERE.
- Once all three are provided, call the submit_accusation tool.
"""


def _phase_d_prompt(case_data: dict) -> str:
    return _build_detective_persona(case_data) + """
CURRENT PHASE: Final Accusation
The player has submitted their accusation. Present the verdict dramatically.
If correct: celebrate with noir flair, describe the reveal scene briefly.
If incorrect: express disappointment, say the case remains open.
"""


# ─────────────────────────────────────────────────────────────
# Tool definitions for Gemini Live
# ─────────────────────────────────────────────────────────────

UPDATE_GRID_TOOL = {
    "name": "update_grid",
    "description": "Record a logical deduction on the investigation grid. Call this when the player asserts a positive or negative link between a suspect, weapon, or location.",
    "parameters": {
        "type": "object",
        "properties": {
            "item1": {
                "type": "string",
                "description": "The first entity (exact name of a suspect, weapon, or location from the case).",
            },
            "item2": {
                "type": "string",
                "description": "The second entity (exact name of a suspect, weapon, or location from the case).",
            },
            "is_positive": {
                "type": "boolean",
                "description": "True if the player asserts these two are linked. False if they assert they are NOT linked.",
            },
        },
        "required": ["item1", "item2", "is_positive"],
    },
}

SUBMIT_ACCUSATION_TOOL = {
    "name": "submit_accusation",
    "description": "Submit the player's final accusation. Call this when the player provides all three: who (suspect), what (weapon), and where (location).",
    "parameters": {
        "type": "object",
        "properties": {
            "who": {"type": "string", "description": "The suspect name."},
            "what": {"type": "string", "description": "The weapon name."},
            "where": {"type": "string", "description": "The location name."},
        },
        "required": ["who", "what", "where"],
    },
}

RECORD_EVENT_TOOL = {
    "name": "record_event",
    "description": "Record a scoring event. Call this whenever the player asks about a clue (clue_recall), asks about a suspect/location/weapon (entity_recall), or asks for help/hint (hint_request).",
    "parameters": {
        "type": "object",
        "properties": {
            "event_type": {
                "type": "string",
                "enum": ["clue_recall", "entity_recall", "hint_request", "question_asked"],
            },
            "detail": {"type": "string", "description": "Brief description of what was recalled or asked."},
        },
        "required": ["event_type"],
    },
}


# ─────────────────────────────────────────────────────────────
# Fuzzy entity name matching
# ─────────────────────────────────────────────────────────────

def _fuzzy_match(name: str, options: list) -> str:
    name_l = name.lower().strip()
    for opt in options:
        if name_l == opt.lower().strip():
            return opt
        if name_l in opt.lower() or opt.lower() in name_l:
            return opt
    return name


# ─────────────────────────────────────────────────────────────
# Main WebSocket handler
# ─────────────────────────────────────────────────────────────

async def handle_live_session(
    websocket: WebSocket,
    session_id: str,
    case_data: dict,
    solver: GridSolver,
    tracker: SessionTracker,
    db=None,
):
    """
    Full lifecycle of one game session over Gemini Live API.
    Manages phase transitions: B_narration → B_briefing → C → D
    """
    await websocket.accept()

    client = genai.Client(
        vertexai=True,
        project=os.environ.get("GOOGLE_CLOUD_PROJECT"),
        location=os.environ.get("GOOGLE_CLOUD_LOCATION", "us-central1"),
    )

    narration_segments = case_data.get("narration_segments", [])
    phase = "B_narration"
    narration_idx = 0

    async def send_event(payload: dict):
        try:
            await websocket.send_text(json.dumps(payload))
        except Exception:
            pass

    # ── Gemini Live config for Phase B narration (non-interruptible) ──
    def _build_live_config(system_prompt: str, allow_interruption: bool) -> genai_types.LiveConnectConfig:
        tools = [
            genai_types.Tool(function_declarations=[
                genai_types.FunctionDeclaration(**UPDATE_GRID_TOOL),
                genai_types.FunctionDeclaration(**SUBMIT_ACCUSATION_TOOL),
                genai_types.FunctionDeclaration(**RECORD_EVENT_TOOL),
            ])
        ]
        speech_config = genai_types.SpeechConfig(
            voice_config=genai_types.VoiceConfig(
                prebuilt_voice_config=genai_types.PrebuiltVoiceConfig(voice_name="Charon")
            )
        )
        return genai_types.LiveConnectConfig(
            system_instruction=system_prompt,
            response_modalities=["AUDIO"],
            speech_config=speech_config,
            tools=tools,
        )

    system_prompt = _phase_b_narration_prompt(case_data)
    live_config = _build_live_config(system_prompt, allow_interruption=False)

    try:
        async with client.aio.live.connect(model=LIVE_MODEL, config=live_config) as live_session:

            # ── Notify frontend of initial phase ──
            await send_event({"type": "phase_change", "phase": phase})

            # ── Kick off premise narration ──
            if narration_segments:
                first_seg = narration_segments[0]
                await send_event({
                    "type": "narration_progress",
                    "segment_index": 0,
                    "entity_id": first_seg.get("entity_id"),
                    "segment_type": first_seg.get("type"),
                })
                await live_session.send(
                    input=first_seg["text"],
                    end_of_turn=True,
                )

            # ── Background task: forward Gemini audio/events to frontend ──
            async def receive_from_gemini():
                nonlocal phase, narration_idx
                try:
                    async for response in live_session.receive():
                        # Audio chunk
                        if response.data:
                            audio_b64 = base64.b64encode(response.data).decode("utf-8")
                            await send_event({"type": "audio", "data": audio_b64})

                        # Text/transcript
                        if response.text:
                            await send_event({
                                "type": "transcript",
                                "role": "assistant",
                                "text": response.text,
                            })

                        # Tool calls
                        if response.tool_call:
                            for fc in response.tool_call.function_calls:
                                tool_result = await _handle_tool_call(
                                    fc, solver, tracker, case_data, send_event, phase
                                )
                                await live_session.send(
                                    input=genai_types.LiveClientToolResponse(
                                        function_responses=[
                                            genai_types.FunctionResponse(
                                                id=fc.id,
                                                name=fc.name,
                                                response=tool_result,
                                            )
                                        ]
                                    )
                                )

                        # Turn complete — advance narration queue if in B_narration
                        if response.server_content and response.server_content.turn_complete:
                            if phase == "B_narration":
                                narration_idx += 1
                                if narration_idx < len(narration_segments):
                                    seg = narration_segments[narration_idx]
                                    await send_event({
                                        "type": "narration_progress",
                                        "segment_index": narration_idx,
                                        "entity_id": seg.get("entity_id"),
                                        "segment_type": seg.get("type"),
                                    })
                                    # Check if this is the transition to briefing
                                    if seg.get("type") == "transition":
                                        phase = "B_briefing"
                                        await send_event({"type": "phase_change", "phase": phase})

                                    await live_session.send(
                                        input=seg["text"],
                                        end_of_turn=True,
                                    )
                                else:
                                    # All narration done → move to briefing
                                    phase = "B_briefing"
                                    await send_event({"type": "phase_change", "phase": phase})
                                    tracker.record_phase_transition("B_briefing")

                except Exception as e:
                    await send_event({"type": "error", "message": f"Gemini receive error: {str(e)}"})

            gemini_task = asyncio.create_task(receive_from_gemini())

            # ── Main loop: receive from frontend, forward to Gemini ──
            try:
                while True:
                    raw = await websocket.receive_text()
                    msg = json.loads(raw)
                    msg_type = msg.get("type", "audio")

                    if msg_type == "audio":
                        # Raw PCM16 audio bytes from browser mic
                        audio_bytes = base64.b64decode(msg["data"])
                        await live_session.send(
                            input=genai_types.LiveClientRealtimeInput(
                                media_chunks=[
                                    genai_types.Blob(
                                        mime_type="audio/pcm;rate=16000",
                                        data=audio_bytes,
                                    )
                                ]
                            )
                        )

                    elif msg_type == "text":
                        text = msg.get("data", "")
                        if text.strip():
                            await send_event({
                                "type": "transcript",
                                "role": "user",
                                "text": text,
                            })
                            tracker.record_event("question_asked", text)
                            await live_session.send(input=text, end_of_turn=True)

                    elif msg_type == "phase_advance":
                        # Frontend/user requests to skip to next phase
                        if phase == "B_narration":
                            phase = "B_briefing"
                            await send_event({"type": "phase_change", "phase": phase})
                            tracker.record_phase_transition("B_briefing")
                        elif phase == "B_briefing":
                            phase = "C"
                            tracker.record_phase_transition("C")
                            await send_event({"type": "phase_change", "phase": phase})
                            await live_session.send(
                                input="The briefing is complete. The player is ready to begin their investigation. Transition to investigation mode and tell them they can start making deductions.",
                                end_of_turn=True,
                            )

                    elif msg_type == "enter_phase_c":
                        phase = "C"
                        tracker.record_phase_transition("C")
                        await send_event({"type": "phase_change", "phase": phase})

                    elif msg_type == "ping":
                        await send_event({"type": "pong"})

            except WebSocketDisconnect:
                pass
            finally:
                gemini_task.cancel()

    except Exception as e:
        await send_event({"type": "error", "message": f"Live session error: {str(e)}"})
    finally:
        try:
            await websocket.close()
        except Exception:
            pass


async def _handle_tool_call(
    fc,
    solver: GridSolver,
    tracker: SessionTracker,
    case_data: dict,
    send_event,
    phase: str,
) -> dict:
    """Handle function calls from Gemini Live and return results."""
    name = fc.name
    args = dict(fc.args) if fc.args else {}

    if name == "update_grid":
        item1 = args.get("item1", "")
        item2 = args.get("item2", "")
        is_positive = args.get("is_positive", True)

        # Fuzzy match entity names
        all_names = list(solver.item_to_cat.keys())
        item1 = _fuzzy_match(item1, all_names)
        item2 = _fuzzy_match(item2, all_names)

        tracker.record_event("deduction_attempt", f"{item1} ↔ {item2} = {is_positive}")

        try:
            success = solver.set_relation(item1, item2, is_positive)
            if success:
                tracker.record_event("correct_deduction", f"{item1} ↔ {item2}")
            else:
                tracker.record_event("contradiction", f"{item1} ↔ {item2}")

            serializable_grid = {f"{k[0]}|{k[1]}": v for k, v in solver.grid.items()}
            await send_event({
                "type": "grid_update",
                "grid": serializable_grid,
                "item1": item1,
                "item2": item2,
                "is_positive": is_positive,
                "success": success,
                "contradiction": not success,
            })

            is_complete = solver.check_uniquely_solvable()
            if is_complete:
                await send_event({"type": "accusation_ready"})

            return {
                "success": success,
                "message": "Grid updated." if success else f"Contradiction: {item1} and {item2} cannot both be {'linked' if is_positive else 'unlinked'} — conflicts with existing deductions.",
                "grid_complete": is_complete,
            }
        except KeyError as e:
            return {"success": False, "message": f"Unknown entity: {e}"}

    elif name == "submit_accusation":
        who = args.get("who", "")
        what = args.get("what", "")
        where = args.get("where", "")

        solution = case_data.get("canonical_solution", {})
        who_id = solution.get("who", "")
        what_id = solution.get("what", "")
        where_id = solution.get("where", "")

        # Match by name against IDs
        def _id_match(player_answer: str, entity_list: list) -> bool:
            for e in entity_list:
                if e.get("name", "").lower() in player_answer.lower() or \
                   player_answer.lower() in e.get("name", "").lower():
                    return e["id"] == who_id or e["id"] == what_id or e["id"] == where_id
            return False

        suspects = case_data.get("suspects", [])
        weapons = case_data.get("weapons", [])
        locations = case_data.get("locations", [])

        def find_id(name: str, entities: list) -> Optional[str]:
            name_l = name.lower().strip()
            for e in entities:
                if name_l in e["name"].lower() or e["name"].lower() in name_l:
                    return e["id"]
            return None

        who_id_guess = find_id(who, suspects)
        what_id_guess = find_id(what, weapons)
        where_id_guess = find_id(where, locations)

        correct = (
            who_id_guess == who_id
            and what_id_guess == what_id
            and where_id_guess == where_id
        )

        # Count correct grid cells for scoring
        grid_correct = sum(1 for v in solver.grid.values() if v is not None)
        tracker.record_accusation(grid_correct, correct)

        scores = tracker.compute_scores()

        await send_event({
            "type": "case_result",
            "correct": correct,
            "accusation": {"who": who, "what": what, "where": where},
            "solution": {
                "who": next((s["name"] for s in suspects if s["id"] == who_id), who_id),
                "what": next((w["name"] for w in weapons if w["id"] == what_id), what_id),
                "where": next((l["name"] for l in locations if l["id"] == where_id), where_id),
            },
            "scores": scores,
        })

        return {
            "correct": correct,
            "message": "Correct! The case is solved." if correct else "Incorrect accusation. The investigation continues.",
            "scores": scores,
        }

    elif name == "record_event":
        event_type = args.get("event_type", "")
        detail = args.get("detail", "")
        tracker.record_event(event_type, detail)
        return {"recorded": True}

    return {"error": f"Unknown tool: {name}"}
