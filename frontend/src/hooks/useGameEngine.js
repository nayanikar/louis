/**
 * useGameEngine — Central game state manager for Neural Detectives.
 *
 * Phase machine: A (Lobby) → B (Narration) → C (Investigation) → D (Result)
 * Drives state updates from live WS events received via useLiveVoice.
 */

import { useState, useCallback, useRef } from 'react';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000';

export function useGameEngine() {
  // ── Core state ────────────────────────────────────────────
  const [phase, setPhase] = useState('A'); // A | B_narration | B_briefing | C | D
  const [caseData, setCaseData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  // Phase B
  const [narrationSegmentIndex, setNarrationSegmentIndex] = useState(0);
  const [activeEntityId, setActiveEntityId] = useState(null); // entity being narrated
  const [comicPanelUrls, setComicPanelUrls] = useState([]);

  // Phase C
  const [gridState, setGridState] = useState({}); // "item1|item2": true|false|null
  const [lastGridUpdate, setLastGridUpdate] = useState(null);
  const [accusationReady, setAccusationReady] = useState(false);

  // Phase D
  const [caseResult, setCaseResult] = useState(null); // { correct, accusation, solution, scores }

  // Transcript log
  const [transcripts, setTranscripts] = useState([]);

  const mediaPollRef = useRef(null);

  // ── Handle live WS events ─────────────────────────────────
  const handleLiveEvent = useCallback((event) => {
    switch (event.type) {
      case 'phase_change':
        setPhase(event.phase);
        break;

      case 'narration_progress':
        setNarrationSegmentIndex(event.segment_index ?? 0);
        setActiveEntityId(event.entity_id ?? null);
        break;

      case 'grid_update': {
        const newGrid = event.grid || {};
        setGridState(prev => ({ ...prev, ...newGrid }));
        setLastGridUpdate({
          item1: event.item1,
          item2: event.item2,
          isPositive: event.is_positive,
          success: event.success,
          contradiction: event.contradiction,
        });
        break;
      }

      case 'accusation_ready':
        setAccusationReady(true);
        break;

      case 'case_result':
        setCaseResult({
          correct: event.correct,
          accusation: event.accusation,
          solution: event.solution,
          scores: event.scores,
        });
        setPhase('D');
        break;

      case 'transcript':
        setTranscripts(prev => [
          ...prev.slice(-49), // keep last 50
          { role: event.role, text: event.text, ts: Date.now() },
        ]);
        break;

      case 'error':
        setError(event.message);
        break;

      default:
        break;
    }
  }, []);

  // ── Generate new case (Phase A → B) ──────────────────────
  const generateNewCase = useCallback(async (difficulty) => {
    setIsLoading(true);
    setError(null);
    setCaseData(null);
    setGridState({});
    setTranscripts([]);
    setAccusationReady(false);
    setCaseResult(null);
    setNarrationSegmentIndex(0);
    setActiveEntityId(null);
    setComicPanelUrls([]);

    try {
      const res = await fetch(
        `${API_BASE}/api/game/new?difficulty=${difficulty.toLowerCase()}`,
        { method: 'POST' }
      );
      if (!res.ok) throw new Error(`Server error: ${res.status}`);
      const data = await res.json();
      const c = data.case;
      setCaseData(c);
      setComicPanelUrls(c.comic_panel_urls || []);
      setPhase('B_narration');

      // Start background media polling
      startMediaPoll(c.case_id);

      return c;
    } catch (err) {
      setError(err.message);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Media polling (comic panels + entity images) ──────────
  const startMediaPoll = useCallback((caseId) => {
    if (mediaPollRef.current) clearInterval(mediaPollRef.current);

    let attempts = 0;
    const maxAttempts = 24; // 4 minutes at 10s interval

    mediaPollRef.current = setInterval(async () => {
      attempts++;
      if (attempts > maxAttempts) {
        clearInterval(mediaPollRef.current);
        return;
      }
      try {
        const res = await fetch(`${API_BASE}/api/game/media/${caseId}`);
        const data = await res.json();

        if (data.comic_panel_urls?.length) {
          setComicPanelUrls(data.comic_panel_urls);
        }

        // Update entity images
        setCaseData(prev => {
          if (!prev) return prev;
          return {
            ...prev,
            suspects: data.suspects || prev.suspects,
            weapons: data.weapons || prev.weapons,
            locations: data.locations || prev.locations,
          };
        });

        if (data.status === 'done') {
          clearInterval(mediaPollRef.current);
        }
      } catch (e) {
        console.warn('Media poll error', e);
      }
    }, 10000);
  }, []);

  // ── Advance from narration to investigation ───────────────
  const enterInvestigation = useCallback(() => {
    setPhase('C');
  }, []);

  return {
    // State
    phase,
    caseData,
    isLoading,
    error,

    // Phase B
    narrationSegmentIndex,
    activeEntityId,
    comicPanelUrls,

    // Phase C
    gridState,
    lastGridUpdate,
    accusationReady,

    // Phase D
    caseResult,

    // Shared
    transcripts,

    // Actions
    generateNewCase,
    handleLiveEvent,
    enterInvestigation,
    setPhase,
  };
}
