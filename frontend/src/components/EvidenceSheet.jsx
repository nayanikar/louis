import { useState } from 'react';

/**
 * EvidenceSheet — left panel in Phase C showing the clues list.
 * Clues can be highlighted when recalled during conversation.
 * Matches the "CLUES & EVIDENCE" card from the design mocks.
 */
const EvidenceSheet = ({ clues = [], highlightedIndex = null }) => {
  const [markedClues, setMarkedClues] = useState(new Set());

  const toggleMark = (idx) => {
    setMarkedClues(prev => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  return (
    <div className="evidence-sheet glass-panel">
      <div className="evidence-header">
        <span className="evidence-stamp">EVIDENCE</span>
        <h3>Clues &amp; Notes</h3>
      </div>

      <ul className="evidence-clues">
        {clues.map((clue, idx) => (
          <li
            key={idx}
            className={`evidence-clue
              ${highlightedIndex === idx ? 'highlighted' : ''}
              ${markedClues.has(idx) ? 'marked' : ''}
            `}
            onClick={() => toggleMark(idx)}
            title="Click to mark / unmark"
          >
            <span className="clue-num">{idx + 1}</span>
            <span className="clue-text">{clue}</span>
            {markedClues.has(idx) && <span className="clue-check">✓</span>}
          </li>
        ))}
      </ul>

      <div className="evidence-footer">
        <span className="evidence-hint">Click a clue to mark it</span>
      </div>
    </div>
  );
};

export default EvidenceSheet;
