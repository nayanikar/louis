import json
import uuid
import base64
import asyncio
from typing import Dict, Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import os
import uvicorn
import google.auth
import google.auth.transport.requests
import requests as http_requests

from database import get_database, close_database_connection
from schemas.session import SessionState
from grid.solver import GridSolver
from agents.case_factory import build_new_case_workflow
from agents.live_agent import handle_live_session
from scoring.tracker import SessionTracker

app = FastAPI(title="Neural Detectives API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup_db_client():
    get_database()


@app.on_event("shutdown")
async def shutdown_db_client():
    await close_database_connection()


@app.get("/")
async def root():
    return {"message": "Neural Detectives API — ready"}


# In-memory stores (session-scoped, survive server restarts via MongoDB)
active_solvers: Dict[str, GridSolver] = {}
active_cases: Dict[str, dict] = {}
active_trackers: Dict[str, SessionTracker] = {}


# ─────────────────────────────────────────────────────────────
# Case generation
# ─────────────────────────────────────────────────────────────

@app.post("/api/game/new")
async def start_new_game(difficulty: str = "easy"):
    """
    Generate a full case. Returns immediately after the LLM call.
    Media (comic panels, entity images) generate asynchronously in background.
    """
    db = get_database()
    case_package = await build_new_case_workflow(difficulty, db=db)

    await db["cases"].insert_one(case_package)
    case_package.pop("_id", None)

    case_id = case_package["case_id"]
    active_cases[case_id] = case_package

    suspects = [s["name"] for s in case_package["suspects"]]
    weapons = [w["name"] for w in case_package["weapons"]]
    locations = [l["name"] for l in case_package["locations"]]
    active_solvers[case_id] = GridSolver(suspects, weapons, locations)
    active_trackers[case_id] = SessionTracker(case_id, case_package)

    return {"status": "success", "case_id": case_id, "case": case_package}


# ─────────────────────────────────────────────────────────────
# Media polling endpoints
# ─────────────────────────────────────────────────────────────

@app.get("/api/game/media/{case_id}")
async def get_media_status(case_id: str):
    """
    Poll for background-generated media: comic panels + entity images.
    Frontend calls this every 10s after case loads.
    Returns current state of comic_panel_urls and entity image_urls.
    """
    db = get_database()
    case_data = await db["cases"].find_one({"case_id": case_id})
    if not case_data:
        raise HTTPException(status_code=404, detail="Case not found")
    case_data.pop("_id", None)

    comic_panels = case_data.get("comic_panel_urls", [])
    suspects = case_data.get("suspects", [])
    weapons = case_data.get("weapons", [])
    locations = case_data.get("locations", [])

    all_entities_have_images = all(
        e.get("image_url") for e in suspects + weapons + locations
    )
    all_panels_ready = len(comic_panels) > 0 and all(comic_panels)

    return {
        "status": "done" if (all_panels_ready and all_entities_have_images) else "pending",
        "comic_panel_urls": comic_panels,
        "suspects": suspects,
        "weapons": weapons,
        "locations": locations,
    }


@app.get("/api/game/suspects/{case_id}")
async def get_suspects(case_id: str):
    """Legacy endpoint — kept for compatibility."""
    db = get_database()
    case_data = await db["cases"].find_one({"case_id": case_id})
    if not case_data:
        return {"status": "error", "message": "Case not found"}
    case_data.pop("_id", None)
    suspects = case_data.get("suspects", [])
    all_have_images = all(s.get("image_url") for s in suspects)
    return {"status": "done" if all_have_images else "pending", "suspects": suspects}


@app.get("/api/game/video_status/{case_id}")
async def get_video_status(case_id: str):
    """Poll the Vertex AI LRO for background video generation."""
    db = get_database()
    case_data = active_cases.get(case_id)
    if not case_data:
        case_data = await db["cases"].find_one({"case_id": case_id})
        if case_data:
            case_data.pop("_id", None)

    if not case_data:
        return {"status": "error", "message": "Case not found"}

    if case_data.get("intro_video_url"):
        return {"status": "done", "video_url": case_data["intro_video_url"]}

    op_name = case_data.get("video_op_name", "")
    if not op_name:
        return {"status": "unavailable"}

    try:
        credentials, _ = google.auth.default()
        credentials.refresh(google.auth.transport.requests.Request())
        location = os.environ.get("GOOGLE_CLOUD_LOCATION", "us-central1")
        url = f"https://{location}-aiplatform.googleapis.com/v1/{op_name}"
        resp = http_requests.get(url, headers={"Authorization": f"Bearer {credentials.token}"})

        if not resp.ok:
            return {"status": "pending", "detail": resp.text}

        op_data = resp.json()
        if not op_data.get("done", False):
            return {"status": "pending"}

        video_uri = op_data.get("response", {}).get("videos", [{}])[0].get("uri", "")
        if video_uri:
            case_data["intro_video_url"] = video_uri
            active_cases[case_id] = case_data
            await db["cases"].update_one(
                {"case_id": case_id},
                {"$set": {"intro_video_url": video_uri}},
            )
            return {"status": "done", "video_url": video_uri}
        else:
            return {"status": "error", "message": "No video URI in LRO response"}
    except Exception as e:
        return {"status": "error", "message": str(e)}


# ─────────────────────────────────────────────────────────────
# Scoring
# ─────────────────────────────────────────────────────────────

@app.get("/api/game/score/{session_id}")
async def get_scores(session_id: str):
    """Return the current skill scores for a session."""
    tracker = active_trackers.get(session_id)
    if not tracker:
        raise HTTPException(status_code=404, detail="Session not found")
    return {
        "session_id": session_id,
        "scores": tracker.compute_scores(),
        "stats": tracker.to_dict(),
    }


# ─────────────────────────────────────────────────────────────
# Gemini Live WebSocket
# ─────────────────────────────────────────────────────────────

@app.websocket("/ws/live/{session_id}")
async def live_game_websocket(websocket: WebSocket, session_id: str):
    """
    Primary game WebSocket — proxies audio between browser and Gemini Live API.
    Manages phase state, narration queue, tool calls, and scoring.
    """
    db = get_database()

    # Load case and create solver / tracker if not in memory
    case_data = active_cases.get(session_id)
    if not case_data:
        case_data = await db["cases"].find_one({"case_id": session_id})
        if case_data:
            case_data.pop("_id", None)
            active_cases[session_id] = case_data

    if not case_data:
        await websocket.accept()
        await websocket.send_text(json.dumps({"type": "error", "message": "Case not found"}))
        await websocket.close()
        return

    solver = active_solvers.get(session_id)
    if not solver:
        suspects = [s["name"] for s in case_data.get("suspects", [])]
        weapons = [w["name"] for w in case_data.get("weapons", [])]
        locations = [l["name"] for l in case_data.get("locations", [])]
        solver = GridSolver(suspects, weapons, locations)
        active_solvers[session_id] = solver

    tracker = active_trackers.get(session_id)
    if not tracker:
        tracker = SessionTracker(session_id, case_data)
        active_trackers[session_id] = tracker

    await handle_live_session(
        websocket=websocket,
        session_id=session_id,
        case_data=case_data,
        solver=solver,
        tracker=tracker,
        db=db,
    )


# ─────────────────────────────────────────────────────────────
# Legacy text-based WebSocket (kept for fallback / testing)
# ─────────────────────────────────────────────────────────────

@app.websocket("/ws/game/{session_id}")
async def game_websocket_legacy(websocket: WebSocket, session_id: str):
    """
    Legacy text-only WS kept for backward compatibility.
    Prefer /ws/live/{session_id} for the full experience.
    """
    from agents.runtime import process_voice_intent, generate_louis_response
    await websocket.accept()

    solver = active_solvers.get(session_id)
    case_data = active_cases.get(session_id)

    if not case_data:
        db = get_database()
        case_data = await db["cases"].find_one({"case_id": session_id})
        if case_data:
            case_data.pop("_id", None)
            active_cases[session_id] = case_data
            suspects = [s["name"] for s in case_data.get("suspects", [])]
            weapons = [w["name"] for w in case_data.get("weapons", [])]
            locations = [l["name"] for l in case_data.get("locations", [])]
            solver = GridSolver(suspects, weapons, locations)
            active_solvers[session_id] = solver
        else:
            await websocket.send_text(json.dumps({"error": "No active case data found."}))
            return

    try:
        while True:
            raw_text = await websocket.receive_text()
            data = json.loads(raw_text)
            user_transcript = data.get("transcript", "")

            intent_data = await process_voice_intent(None, user_transcript, case_data)
            validation_feedback = "The grid has been successfully updated with the deductions."

            if intent_data.get("extracted_relations"):
                for rel in intent_data["extracted_relations"]:
                    item1 = rel.get("item1")
                    item2 = rel.get("item2")
                    is_pos = rel.get("is_positive")
                    if item1 and item2:
                        def find_best_match(name, options):
                            name_lower = name.lower()
                            for option in options:
                                if name_lower in option.lower() or option.lower() in name_lower:
                                    return option
                            return name

                        item1_match = find_best_match(item1, solver.item_to_cat.keys())
                        item2_match = find_best_match(item2, solver.item_to_cat.keys())
                        try:
                            success = solver.set_relation(item1_match, item2_match, is_pos)
                            if not success:
                                validation_feedback = f"Contradiction: {item1_match} and {item2_match} conflicts with existing facts."
                                break
                        except KeyError:
                            validation_feedback = f"Unknown entity: {item1} or {item2}."

            if intent_data.get("intent") == "final_accusation":
                who = intent_data.get("accusation_who")
                what = intent_data.get("accusation_what")
                where = intent_data.get("accusation_where")
                sol = case_data.get("canonical_solution", {})
                if who == sol.get("who") and what == sol.get("what") and where == sol.get("where"):
                    validation_feedback = "The user has solved the case correctly!"
                else:
                    validation_feedback = "Incorrect accusation. Review the facts."

            louis_response_data = await generate_louis_response(None, intent_data, validation_feedback, user_transcript)
            louis_text = louis_response_data.get("text", "")
            louis_audio = louis_response_data.get("audio_b64", "")

            serializable_grid = {f"{k[0]}|{k[1]}": v for k, v in solver.grid.items()}
            payload = {
                "type": "game_update",
                "voice_response": louis_text,
                "audio_base64": louis_audio,
                "grid_update": serializable_grid,
                "is_solved": validation_feedback == "The user has solved the case correctly!",
            }
            await websocket.send_text(json.dumps(payload))

    except WebSocketDisconnect:
        print(f"Client disconnected from legacy session {session_id}")
    except Exception as e:
        print(f"WebSocket Error: {e}")
        await websocket.send_text(json.dumps({"error": str(e)}))


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
