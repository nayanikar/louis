from google import genai
from pydantic import BaseModel, Field
from typing import List, Optional
import os
import base64
from google.cloud import texttospeech

from schemas.session import SessionState

class ExtractedRelation(BaseModel):
    item1: str = Field(description="The first entity (e.g., suspect name, weapon, or location).")
    item2: str = Field(description="The second entity related to item1.")
    is_positive: bool = Field(description="True if the user asserts they are linked, False if they assert they are NOT linked.")

class UserIntentExtraction(BaseModel):
    intent: str = Field(description="Enum: 'make_deduction', 'ask_question', 'final_accusation', 'general_chat'.")
    referenced_entities: List[str] = Field(description="List of exact names of suspects, weapons, or locations mentioned by the user.")
    extracted_relations: List[ExtractedRelation] = Field(description="Any logical deductions the user is trying to make for the grid.")
    accusation_who: Optional[str] = None
    accusation_what: Optional[str] = None
    accusation_where: Optional[str] = None

def get_genai_client():
    return genai.Client()

async def process_voice_intent(session: SessionState, user_transcript: str, case_package: dict) -> dict:
    """
    Takes the player's transcript, extracts entity references, intent, and possible grid deductions.
    Returns structured data detailing the analysis to ground Detective Louis.
    """
    client = get_genai_client()
    
    # We provide the available entities so the LLM knows what to map to
    available_entities = [s["name"] for s in case_package.get("suspects", [])] + \
                         [w["name"] for w in case_package.get("weapons", [])] + \
                         [l["name"] for l in case_package.get("locations", [])]

    prompt = f"""
    You are the rigorous logic engine for a murder mystery game.
    Available entities in this case: {', '.join(available_entities)}
    
    User transcript: "{user_transcript}"
    
    Task: Extract the user's intent, the entities they mentioned, and any logical relations they are trying to assert for the deduction grid.
    
    CRITICAL ACCURACY RULES for ExtractedRelations:
    1. Only use EXACT names from the "Available entities" list for item1 and item2.
    2. If the user says "the letter opener was on the roof", item1 must be the exact Weapon name (e.g., "Antique Letter Opener") and item2 must be the exact Location name (e.g., "The Rooftop Terrace").
    3. Do not invent entities. 
    
    If they are making a final accusation, populate the accusation fields.
    """
    
    response = client.models.generate_content(
        model='gemini-2.5-flash',
        contents=prompt,
        config={
            'response_mime_type': 'application/json',
            'response_schema': UserIntentExtraction,
        }
    )
    
    import json
    return json.loads(response.text)

def synthesize_detective_voice(text: str) -> str:
    try:
        client = texttospeech.TextToSpeechClient()
        synthesis_input = texttospeech.SynthesisInput(text=text)
        voice = texttospeech.VoiceSelectionParams(
            language_code="en-US", name="en-US-Journey-D"
        )
        audio_config = texttospeech.AudioConfig(
            audio_encoding=texttospeech.AudioEncoding.MP3
        )
        res = client.synthesize_speech(
            input=synthesis_input, voice=voice, audio_config=audio_config
        )
        return base64.b64encode(res.audio_content).decode('utf-8')
    except Exception as e:
        print(f"TTS Synthesis Error: {e}")
        return ""

async def generate_louis_response(session: SessionState, intent_data: dict, validation_feedback: str, user_transcript: str) -> dict:
    """
    Generates the final voice reply for Detective Louis based on retrieved context.
    """
    client = get_genai_client()
    
    system_prompt = """
    You are Detective Louis, a grizzled, deep-voiced Noir detective solving a murder puzzle with the user.
    Vary your responses to feel like a natural conversation. If it's a simple deduction, give a short, blunt 1-sentence confirmation. If they ask a deeper question or make a major deduction, give a slightly more detailed (but still very direct and hardboiled) 2-3 sentence response.
    Never be overly verbose. Stay in character.
    Do NOT give away the final answers. Guide the user based on the validation feedback.
    If validation_feedback says a deduction contradicts the facts, point it out bluntly.
    """
    
    context = f"User Intent: {intent_data.get('intent')}\nSystem Validation Feedback: {validation_feedback}\nUser Transcript: {user_transcript}"
    
    response = client.models.generate_content(
        model='gemini-2.5-flash',
        contents=f"{system_prompt}\n\n{context}",
    )
    
    text_content = response.text
    audio_b64 = synthesize_detective_voice(text_content)
    
    return {"text": text_content, "audio_b64": audio_b64}

