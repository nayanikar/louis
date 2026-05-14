from google import genai
from pydantic import BaseModel, Field
from typing import List, Optional
import os
import json
import uuid
import asyncio
import hashlib
import base64

# ============================================================
# Pydantic Schemas for Structured LLM Output
# ============================================================

class GeneratedEntity(BaseModel):
    id: str
    name: str = Field(description="Creative names matching a noir mystery.")
    description: str = Field(description="Short physical and personality description.")


class GeneratedSuspect(GeneratedEntity):
    traits: List[str] = Field(
        description="A list of 2 or 3 defining characteristics (e.g., '6ft tall', 'Left-handed', 'Chain smoker')"
    )


class NarrationSegmentOutput(BaseModel):
    type: str = Field(description="One of: premise, suspect, weapon, location, transition")
    entity_id: Optional[str] = Field(default=None, description="The entity id this segment introduces (null for premise/transition)")
    text: str = Field(description="The detective's spoken narration text for this segment. Noir hardboiled tone. 2-3 sentences max.")


class CaseGenerationOutput(BaseModel):
    title: str = Field(description="A short, catchy noir title. e.g. 'THE ORCHID'S KISS'")
    premise: str = Field(description="A 2-3 paragraph intriguing premise. Dark, cinematic, soft noir 1940s vibe.")
    suspects: List[GeneratedSuspect]
    weapons: List[GeneratedEntity]
    locations: List[GeneratedEntity]
    clues: List[str] = Field(
        description="List of 5-7 short, cryptic, single-sentence clues. Must NOT name suspects directly. Must together uniquely identify the murderer, weapon, and location."
    )
    solution_who: str = Field(description="The ID of the murderer suspect.")
    solution_what: str = Field(description="The ID of the murder weapon.")
    solution_where: str = Field(description="The ID of the murder location.")
    narration_segments: List[NarrationSegmentOutput] = Field(
        description="An ordered list of narration segments for the detective to speak. Start with a 'premise' segment (2-3 sentences of noir intro). Then add one segment per suspect, weapon, and location (type matching). End with a 'transition' segment that warns the player to pay close attention and that they can interrupt with questions."
    )
    comic_panel_prompts: List[str] = Field(
        description="Exactly 4 Imagen prompts for comic strip panels illustrating key moments of this mystery. Noir ink-sketch style. Each prompt is a standalone image description."
    )


def get_genai_client():
    return genai.Client(
        vertexai=True,
        project=os.environ.get("GOOGLE_CLOUD_PROJECT"),
        location=os.environ.get("GOOGLE_CLOUD_LOCATION", "us-central1"),
    )


# ============================================================
# Image Cache Utilities
# ============================================================

def _desc_hash(description: str) -> str:
    return hashlib.md5(description.lower().strip().encode()).hexdigest()


async def _get_cached_image(db, description: str) -> Optional[str]:
    key = _desc_hash(description)
    doc = await db["image_cache"].find_one({"key": key})
    if doc:
        print(f"Cache HIT for description hash {key[:8]}...")
        return doc["image_url"]
    return None


async def _save_image_to_cache(db, description: str, image_url: str):
    key = _desc_hash(description)
    await db["image_cache"].update_one(
        {"key": key},
        {"$set": {"key": key, "image_url": image_url, "description": description[:200]}},
        upsert=True,
    )
    print(f"Saved image to cache (key={key[:8]}...)")


async def _generate_single_image(client, prompt: str, aspect_ratio: str = "1:1") -> str:
    """Generate one image and return base64 data URL. Returns empty string on failure."""
    try:
        res = client.models.generate_images(
            model="imagen-3.0-generate-001",
            prompt=prompt,
            config={
                "number_of_images": 1,
                "aspect_ratio": aspect_ratio,
                "output_mime_type": "image/jpeg",
            },
        )
        img_bytes = res.generated_images[0].image.image_bytes
        b64 = base64.b64encode(img_bytes).decode("utf-8")
        return f"data:image/jpeg;base64,{b64}"
    except Exception as e:
        print(f"Imagen error: {e}")
        return ""


# ============================================================
# Case Generation
# ============================================================

async def generate_case_premise(difficulty: str) -> dict:
    """
    Single Gemini Flash call to generate the entire case including
    narration_segments and comic_panel_prompts.
    """
    client = get_genai_client()

    counts = {"easy": 3, "medium": 4, "hard": 5}
    count = counts.get(difficulty.lower(), 3)

    prompt = f"""You are a master mystery writer creating a logic puzzle in the style of Murdle.
The setting is a dark, cinematic, soft noir world set in the 1940s.

Create a {difficulty} murder mystery case with exactly {count} suspects, {count} weapons, and {count} locations.

For each suspect, provide 2-3 interesting and varied traits (e.g. height, eye color, zodiac sign, handedness, smoking habit, weight, hobby) in their 'traits' array.

CLUE RULES (CRITICAL):
- Write exactly {count + 2} clues — never more.
- Each clue must be a single punchy sentence.
- Do NOT name suspects directly. Instead, reference their traits to force deduction.
  BAD: "Beatrice was in the Library"
  GOOD: "A faint orchid perfume clung to the Library's curtains." (where Beatrice's trait is 'Wears orchid perfume')
- Clues must collectively allow a player to deduce exactly one unique solution (who + what + where).
- The solution IDs must match the 'id' fields of the suspects/weapons/locations you create.

NARRATION SEGMENTS RULES:
- Start with one "premise" segment (type="premise") — a 2-3 sentence atmospheric noir intro spoken by the detective.
- Add one segment per suspect (type="suspect", entity_id=suspect.id) — 1-2 sentences introducing each, referencing their traits mysteriously. Do NOT reveal guilt.
- Add one segment per location (type="location", entity_id=location.id) — 1-2 sentences setting the scene.
- Add one segment per weapon (type="weapon", entity_id=weapon.id) — 1-2 sentences describing the object ominously.
- End with one "transition" segment telling the player the briefing is complete and they may now start asking questions and making deductions.

COMIC PANEL RULES:
- Generate exactly 4 comic panel prompts.
- Style: "noir ink sketch, high contrast black and white, 1940s detective comic style"
- Panels should illustrate: 1) the crime scene atmosphere, 2) a key suspect silhouette, 3) a clue or weapon detail, 4) the detective inspecting evidence.

Output strictly valid JSON matching the schema."""

    response = client.models.generate_content(
        model="gemini-2.5-flash",
        contents=prompt,
        config={
            "response_mime_type": "application/json",
            "response_schema": CaseGenerationOutput,
        },
    )

    return json.loads(response.text)


# ============================================================
# Background Media Generation
# ============================================================

async def generate_comic_panels_in_background(case_package: dict, db):
    """Generate 4 comic strip panel images via Imagen and persist to DB."""
    enable_imagen = os.environ.get("ENABLE_IMAGEN", "false").lower() == "true"
    if not enable_imagen:
        print("ENABLE_IMAGEN=false, skipping comic panel generation")
        return

    client = get_genai_client()
    case_id = case_package["case_id"]
    prompts = case_package.get("comic_panel_prompts", [])
    panel_urls = []

    for i, prompt in enumerate(prompts):
        noir_prompt = f"{prompt}. Noir ink sketch style, high contrast black and white, 1940s detective comic book art, dramatic shadows."
        cached = await _get_cached_image(db, noir_prompt)
        if cached:
            panel_urls.append(cached)
        else:
            url = await _generate_single_image(client, noir_prompt, aspect_ratio="1:1")
            if url:
                await _save_image_to_cache(db, noir_prompt, url)
            panel_urls.append(url)
            await asyncio.sleep(3)  # Rate limit guard

    await db["cases"].update_one(
        {"case_id": case_id},
        {"$set": {"comic_panel_urls": panel_urls}},
    )
    case_package["comic_panel_urls"] = panel_urls
    print(f"Comic panels done for case {case_id}: {len([u for u in panel_urls if u])} generated")


async def generate_entity_images_in_background(case_package: dict, db):
    """
    Generate portrait images for suspects and scene images for weapons/locations.
    Checks cache first. Updates MongoDB when done.
    """
    enable_imagen = os.environ.get("ENABLE_IMAGEN", "false").lower() == "true"
    if not enable_imagen:
        return

    client = get_genai_client()
    case_id = case_package["case_id"]

    async def process_entity(entity: dict, prompt_template: str, aspect: str):
        desc = entity.get("description", "")
        prompt = prompt_template.format(desc=desc, name=entity.get("name", ""))
        cached = await _get_cached_image(db, prompt)
        if cached:
            entity["image_url"] = cached
        else:
            url = await _generate_single_image(client, prompt, aspect_ratio=aspect)
            entity["image_url"] = url
            if url:
                await _save_image_to_cache(db, prompt, url)
            await asyncio.sleep(3)

    suspects = case_package.get("suspects", [])
    weapons = case_package.get("weapons", [])
    locations = case_package.get("locations", [])

    for suspect in suspects:
        await process_entity(
            suspect,
            "Cinematic noir portrait of {desc}. Dramatic side lighting, 1940s noir detective story, film grain, high contrast black and white photography style.",
            "1:1",
        )

    for weapon in weapons:
        await process_entity(
            weapon,
            "Close-up noir still life of {name}: {desc}. Dark tabletop, dramatic spotlight, 1940s crime scene photography style, high contrast.",
            "1:1",
        )

    for location in locations:
        await process_entity(
            location,
            "Atmospheric noir establishing shot of {name}: {desc}. Rainy night, soft shadows, 1940s noir film aesthetic, cinematic wide angle.",
            "16:9",
        )

    await db["cases"].update_one(
        {"case_id": case_id},
        {"$set": {
            "suspects": suspects,
            "weapons": weapons,
            "locations": locations,
        }},
    )
    print(f"Entity images done for case {case_id}")


async def trigger_veo_in_background(case_package: dict, db):
    """Fire a Veo video LRO for the ambient background video."""
    enable_veo = os.environ.get("ENABLE_VEO", "false").lower() == "true"
    if not enable_veo:
        return

    client = get_genai_client()
    from google.genai import types
    try:
        res = client.models.generate_videos(
            model="veo-2.0-generate-001",
            prompt="A dark, moody, cinematic panning shot of a dimly lit 1940s detective office. Soft noir aesthetic, rain hitting the window. High quality, 4k.",
            config=types.GenerateVideosConfig(
                aspect_ratio="16:9",
                person_generation="ALLOW_ADULT",
            ),
        )
        op_name = res.name
        print(f"Veo LRO started: {op_name}")
        await db["cases"].update_one(
            {"case_id": case_package["case_id"]},
            {"$set": {"video_op_name": op_name}},
        )
        case_package["video_op_name"] = op_name
    except Exception as e:
        print(f"Veo trigger failed: {e}")


# ============================================================
# Main Workflow
# ============================================================

async def build_new_case_workflow(difficulty: str, db=None) -> dict:
    """
    Fast single-pass case generation:
    1. One Gemini Flash call (~5-10s) — returns full structured case
    2. Wrap into case_package
    3. Dispatch media generation as background tasks (non-blocking)
    4. Return immediately
    """
    print(f"Generating case (difficulty={difficulty})...")
    generated_data = await generate_case_premise(difficulty)

    case_id = str(uuid.uuid4())

    # Build narration_segments from generated output
    narration_segments = []
    for seg in generated_data.get("narration_segments", []):
        narration_segments.append({
            "type": seg.get("type", "premise"),
            "entity_id": seg.get("entity_id"),
            "text": seg.get("text", ""),
        })

    case_package = {
        "case_id": case_id,
        "difficulty": difficulty,
        "title": generated_data.get("title", "The Mystery"),
        "premise": generated_data.get("premise", ""),
        "suspects": generated_data.get("suspects", []),
        "weapons": generated_data.get("weapons", []),
        "locations": generated_data.get("locations", []),
        "clues": generated_data.get("clues", []),
        "narration_segments": narration_segments,
        "comic_panel_prompts": generated_data.get("comic_panel_prompts", []),
        "comic_panel_urls": [],
        "canonical_solution": {
            "who": generated_data["solution_who"],
            "what": generated_data["solution_what"],
            "where": generated_data["solution_where"],
        },
        "intro_video_url": "",
        "video_op_name": "",
    }

    # Ensure image_url placeholder exists on all entities
    for entity_list in (case_package["suspects"], case_package["weapons"], case_package["locations"]):
        for e in entity_list:
            e.setdefault("image_url", "")

    if db is not None:
        asyncio.create_task(generate_comic_panels_in_background(case_package, db))
        asyncio.create_task(generate_entity_images_in_background(case_package, db))
        asyncio.create_task(trigger_veo_in_background(case_package, db))

    print(f"Case '{case_package['title']}' ready. Media generating in background.")
    return case_package
