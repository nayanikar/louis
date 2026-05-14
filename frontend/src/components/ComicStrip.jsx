import { useState } from 'react';

/**
 * ComicStrip — displays 4 Imagen-generated comic panels in a 2×2 layout
 * matching the noir hand-drawn sketch style from the design mocks.
 * Panels reveal one by one as narration progresses.
 */
const ComicStrip = ({ panels = [], revealedCount = 4 }) => {
  const [expandedPanel, setExpandedPanel] = useState(null);

  // Ensure we always show 4 placeholder slots
  const slots = Array.from({ length: 4 }, (_, i) => panels[i] || null);

  return (
    <div className="comic-strip-container">
      <div className="comic-grid">
        {slots.map((url, idx) => {
          const isRevealed = idx < revealedCount;
          const isExpanded = expandedPanel === idx;

          return (
            <div
              key={idx}
              className={`comic-panel ${isRevealed ? 'revealed' : 'hidden'} ${isExpanded ? 'expanded' : ''}`}
              onClick={() => isRevealed && setExpandedPanel(isExpanded ? null : idx)}
            >
              <div className="panel-inner">
                {url ? (
                  <img
                    src={url}
                    alt={`Panel ${idx + 1}`}
                    className="panel-image"
                    loading="lazy"
                  />
                ) : (
                  <div className="panel-placeholder">
                    {isRevealed ? (
                      <div className="panel-loading">
                        <div className="panel-spinner" />
                      </div>
                    ) : (
                      <div className="panel-lock">
                        <span className="lock-icon">▪</span>
                      </div>
                    )}
                  </div>
                )}
                <div className="panel-number">{idx + 1}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default ComicStrip;
