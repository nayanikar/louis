from pydantic import BaseModel, Field
from typing import Dict, List, Optional


class EntityConfig(BaseModel):
    id: str
    name: str
    description: str
    image_url: Optional[str] = None
    traits: Optional[List[str]] = None


class SuspectConfig(EntityConfig):
    traits: List[str] = []


class NarrationSegment(BaseModel):
    type: str  # "premise" | "suspect" | "weapon" | "location" | "transition"
    entity_id: Optional[str] = None
    text: str


class DifficultyLevel(BaseModel):
    level: str  # easy, medium, hard
    suspect_count: int
    weapon_count: int
    location_count: int
    clue_count: int


class Solution(BaseModel):
    who: str
    what: str
    where: str


class CasePackage(BaseModel):
    case_id: str
    difficulty: str
    title: str = ""
    premise: str
    canonical_solution: Solution
    canonical_grid_solution: Dict[str, Dict[str, bool]] = Field(default_factory=dict)
    suspects: List[EntityConfig] = []
    weapons: List[EntityConfig] = []
    locations: List[EntityConfig] = []
    clues: List[str] = []
    narration_segments: List[NarrationSegment] = []
    comic_panel_prompts: List[str] = []
    comic_panel_urls: List[str] = []
    intro_video_url: Optional[str] = None
    video_op_name: Optional[str] = None
