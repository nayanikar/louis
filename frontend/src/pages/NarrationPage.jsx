import { useNavigate, useLocation } from 'react-router-dom';
import ComicStrip from '../components/ComicStrip';
import EntityReveal from '../components/EntityReveal';

/**
 * NarrationPage — Phase B
 *
 * Layout:
 *  Left half:  CHAPTER title, detective speaking indicator, entity reveals
 *  Right half: Comic strip panels (4 panels)
 *
 * Phases:
 *  B_narration — non-interruptible premise narration, comic panels shown
 *  B_briefing  — suspects/locations/weapons introduced one by one, user can interrupt
 */
const NarrationPage = ({
  caseData,
  phase,
  narrationSegmentIndex,
  activeEntityId,
  comicPanelUrls,
  isSpeaking,
  isNonInterruptible,
  isConnected,
  isMicActive,
  onStartMic,
  onStopMic,
  onEnterInvestigation,
}) => {
  const navigate = useNavigate();
  const location = useLocation();

  // Derive what's currently being introduced in B_briefing
  const suspects = caseData?.suspects || [];
  const weapons = caseData?.weapons || [];
  const locations = caseData?.locations || [];

  const activeEntityType = suspects.find(e => e.id === activeEntityId)
    ? 'suspect'
    : weapons.find(e => e.id === activeEntityId)
      ? 'weapon'
      : 'location';

  // Number of comic panels to reveal (based on narration progress)
  const comicRevealCount = phase === 'B_narration'
    ? Math.min(Math.ceil((narrationSegmentIndex / 1) * 1), 4)
    : 4;

  const handleSkipToInvestigation = () => {
    onEnterInvestigation?.();
    navigate('/investigate', { state: location.state });
  };

  const isInBriefing = phase === 'B_briefing';

  return (
    <div className="narration-page">
      <div className="dot-grid-bg" />

      {/* Header */}
      <header className="narration-header">
        <div className="narration-chapter">
          <span className="chapter-label">CHAPTER</span>
          <h1 className="chapter-title">{caseData?.title || '…'}</h1>
          <span className="chapter-difficulty">CASE LEVEL — {caseData?.difficulty?.toUpperCase()}</span>
        </div>

        <div className="narration-header-controls">
          <div className={`detective-indicator ${isSpeaking ? 'speaking' : ''} ${isNonInterruptible ? 'locked' : ''}`}>
            <span className="detective-dot" />
            <span className="detective-label">
              {isNonInterruptible
                ? 'Detective is speaking — please listen'
                : isSpeaking
                  ? 'Detective is speaking'
                  : isConnected
                    ? 'Detective is listening'
                    : 'Connecting…'}
            </span>
          </div>

          {isInBriefing && (
            <button className="skip-btn" onClick={handleSkipToInvestigation}>
              Start Investigation →
            </button>
          )}
        </div>
      </header>

      {/* Main content split */}
      <div className="narration-body">

        {/* Left — context + entity reveals */}
        <div className="narration-left">
          {phase === 'B_narration' && (
            <div className="premise-card glass-panel">
              <h3>The Case</h3>
              <p className="premise-text">{caseData?.premise}</p>
            </div>
          )}

          {isInBriefing && (
            <div className="briefing-area">
              <div className="suspects-strip">
                <EntityReveal
                  entities={suspects}
                  activeEntityId={activeEntityType === 'suspect' ? activeEntityId : null}
                  type="suspect"
                />
              </div>
              <div className="locations-strip">
                <EntityReveal
                  entities={locations}
                  activeEntityId={activeEntityType === 'location' ? activeEntityId : null}
                  type="location"
                />
              </div>
              <div className="weapons-strip">
                <EntityReveal
                  entities={weapons}
                  activeEntityId={activeEntityType === 'weapon' ? activeEntityId : null}
                  type="weapon"
                />
              </div>
            </div>
          )}

          {/* Mic controls for briefing */}
          {isInBriefing && (
            <div className="narration-mic-area glass-panel">
              <div className={`waveform ${isMicActive || isSpeaking ? 'active' : ''} ${isMicActive ? 'mic-active' : ''}`}>
                {[...Array(7)].map((_, i) => <div key={i} className="bar" />)}
              </div>
              <div className="narration-mic-controls">
                <button
                  className={`mic-btn ${isMicActive ? 'recording' : ''}`}
                  onClick={isMicActive ? onStopMic : onStartMic}
                  disabled={!isConnected || isNonInterruptible}
                >
                  <span>{isMicActive ? '⏹ Stop' : '🎙 Ask a Question'}</span>
                </button>
              </div>
              <p className="mic-hint">Ask about any suspect, weapon, or location. Detective Louis will answer.</p>
            </div>
          )}
        </div>

        {/* Right — comic strip */}
        <div className="narration-right">
          <div className="comic-area glass-panel">
            <div className="comic-area-header">
              <span className="comic-label">CASE VISUAL RECORD</span>
            </div>
            <ComicStrip
              panels={comicPanelUrls}
              revealedCount={comicRevealCount}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default NarrationPage;
