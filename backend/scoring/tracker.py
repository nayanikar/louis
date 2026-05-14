"""
Session scoring tracker for Neural Detectives.

Tracks in-game events and computes 4 skill scores deterministically:
  - Memory (0-100): How well the player recalled clues and case details
  - Logical Consistency (0-100): How contradiction-free their deductions were
  - Deduction Accuracy (0-100): % of grid correctly filled before final accusation
  - Investigative Judgment (0-100): Efficiency and quality of the investigation

The first three are fully deterministic. Investigative Judgment uses a post-game
Gemini Flash call to evaluate the quality of questions asked.
"""

import time
from typing import Dict, List, Optional
import os


class SessionTracker:
    def __init__(self, session_id: str, case_data: dict):
        self.session_id = session_id
        self.case_data = case_data
        self.start_time = time.time()
        self.phase_times: Dict[str, float] = {"B": time.time()}

        # Counters
        self.clue_recalls: int = 0
        self.entity_recalls: int = 0  # Suspect/weapon/location questions
        self.deduction_attempts: int = 0
        self.correct_deductions: int = 0
        self.contradictions: int = 0
        self.hints_requested: int = 0
        self.questions_asked: List[str] = []  # For Investigative Judgment
        self.total_clues = len(case_data.get("clues", []))

        # Grid tracking
        self.grid_cells_total: int = self._count_grid_cells()
        self.grid_cells_correct_at_accusation: int = 0
        self.accusation_correct: bool = False

    def _count_grid_cells(self) -> int:
        s = len(self.case_data.get("suspects", []))
        w = len(self.case_data.get("weapons", []))
        l = len(self.case_data.get("locations", []))
        # Total cross-category pairs: S×W + S×L + W×L
        return s * w + s * l + w * l

    def record_event(self, event_type: str, detail: str = ""):
        """Record a scoring event from the live agent."""
        if event_type == "clue_recall":
            self.clue_recalls += 1
        elif event_type == "entity_recall":
            self.entity_recalls += 1
        elif event_type == "deduction_attempt":
            self.deduction_attempts += 1
        elif event_type == "correct_deduction":
            self.correct_deductions += 1
        elif event_type == "contradiction":
            self.contradictions += 1
        elif event_type == "hint_request":
            self.hints_requested += 1
        elif event_type == "question_asked":
            self.questions_asked.append(detail)

    def record_phase_transition(self, phase: str):
        self.phase_times[phase] = time.time()

    def record_accusation(self, grid_correct_count: int, accusation_correct: bool):
        self.grid_cells_correct_at_accusation = grid_correct_count
        self.accusation_correct = accusation_correct

    def _score_memory(self) -> int:
        """
        Memory = how many times the player correctly recalled clues or details.
        Normalized against a target of 2 recalls per clue being 'perfect'.
        """
        if self.total_clues == 0:
            return 50
        target = self.total_clues * 2
        raw = min(self.clue_recalls + self.entity_recalls, target)
        return int((raw / target) * 100)

    def _score_logical_consistency(self) -> int:
        """
        Logical Consistency = 100 - (contradictions / deduction_attempts * 100).
        Perfect if no contradictions were made. Capped at 0 minimum.
        """
        if self.deduction_attempts == 0:
            return 70  # Neutral if no deductions were made
        contradiction_rate = self.contradictions / max(self.deduction_attempts, 1)
        return max(0, int((1.0 - contradiction_rate) * 100))

    def _score_deduction_accuracy(self) -> int:
        """
        Deduction Accuracy = % of grid cells correctly determined before accusation.
        """
        if self.grid_cells_total == 0:
            return 0
        return int((self.grid_cells_correct_at_accusation / self.grid_cells_total) * 100)

    def _score_investigative_judgment(self) -> int:
        """
        Investigative Judgment — deterministic proxy score.
        Based on: ratio of correct to total deductions, hint usage penalty,
        and whether accusation was correct.
        """
        base = 60

        # Bonus for high deduction accuracy
        if self.deduction_attempts > 0:
            accuracy = self.correct_deductions / self.deduction_attempts
            base += int(accuracy * 20)

        # Bonus for correct accusation
        if self.accusation_correct:
            base += 15

        # Penalty for excessive hints
        hint_penalty = min(self.hints_requested * 5, 25)
        base -= hint_penalty

        # Bonus for asking questions (shows engagement)
        question_bonus = min(len(self.questions_asked) * 3, 15)
        base += question_bonus

        return max(0, min(100, base))

    def compute_scores(self) -> Dict[str, int]:
        return {
            "memory": self._score_memory(),
            "logical_consistency": self._score_logical_consistency(),
            "deduction_accuracy": self._score_deduction_accuracy(),
            "investigative_judgment": self._score_investigative_judgment(),
        }

    def to_dict(self) -> dict:
        return {
            "session_id": self.session_id,
            "clue_recalls": self.clue_recalls,
            "entity_recalls": self.entity_recalls,
            "deduction_attempts": self.deduction_attempts,
            "correct_deductions": self.correct_deductions,
            "contradictions": self.contradictions,
            "hints_requested": self.hints_requested,
            "accusation_correct": self.accusation_correct,
            "grid_cells_total": self.grid_cells_total,
            "grid_cells_correct_at_accusation": self.grid_cells_correct_at_accusation,
            "elapsed_seconds": int(time.time() - self.start_time),
        }
