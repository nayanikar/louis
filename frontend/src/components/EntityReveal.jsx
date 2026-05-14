import { useEffect, useRef } from 'react';

/**
 * EntityReveal — shows suspects, weapons, and locations in a strip layout
 * as they are introduced during Phase B briefing.
 * Matches the horizontal image strip from the design mocks.
 */
const EntityReveal = ({ entities = [], activeEntityId = null, type = 'suspect' }) => {
  const containerRef = useRef(null);

  // Auto-scroll to active entity
  useEffect(() => {
    if (!activeEntityId || !containerRef.current) return;
    const el = containerRef.current.querySelector(`[data-id="${activeEntityId}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [activeEntityId]);

  if (entities.length === 0) return null;

  const typeColors = {
    suspect: 'var(--accent-gold)',
    weapon: 'var(--accent-red)',
    location: '#6b8fa3',
  };
  const color = typeColors[type] || 'var(--accent-gold)';

  return (
    <div className="entity-reveal-section">
      <div className="entity-reveal-label" style={{ color }}>
        {type.toUpperCase()}S
      </div>
      <div className="entity-reveal-strip" ref={containerRef}>
        {entities.map((entity) => {
          const isActive = entity.id === activeEntityId;
          return (
            <div
              key={entity.id}
              data-id={entity.id}
              className={`entity-reveal-card ${isActive ? 'active' : ''}`}
              style={{ '--card-accent': color }}
            >
              <div className="entity-image-box">
                {entity.image_url ? (
                  <img src={entity.image_url} alt={entity.name} className="entity-reveal-img" />
                ) : (
                  <div className="entity-reveal-placeholder">
                    <div className="entity-initial">{entity.name?.[0] || '?'}</div>
                  </div>
                )}
                {isActive && <div className="entity-active-ring" />}
              </div>
              <div className="entity-reveal-name">{entity.name}</div>
              {isActive && entity.description && (
                <div className="entity-reveal-desc">{entity.description}</div>
              )}
              {isActive && entity.traits?.length > 0 && (
                <div className="entity-traits">
                  {entity.traits.map((t, i) => (
                    <span key={i} className="trait-tag">{t}</span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default EntityReveal;
