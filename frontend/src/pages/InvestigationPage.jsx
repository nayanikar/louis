import { useState } from 'react';
import EvidenceSheet from '../components/EvidenceSheet';
import LogicGrid from '../components/LogicGrid';
import DeductionPanel from '../components/DeductionPanel';
import VoicePanel from '../components/VoicePanel';

/**
 * InvestigationPage — Phase C
 *
 * Layout (matches design mock 4):
 *   Left ⅓:   EvidenceSheet (clues list) + VoicePanel
 *   Center:   LogicGrid (the main deduction grid)
 *   Right ⅓:  DeductionPanel (WHO / WHAT / WHERE + accusation)
 */
const InvestigationPage = ({
  caseData,
  gridState,
  lastGridUpdate,
  accusationReady,
  transcripts,
  isSpeaking,
  isNonInterruptible,
  isConnected,
  isMicActive,
  onStartMic,
  onStopMic,
  onSendText,
  onAccuse,
}) => {
  const [highlightedClueIdx] = useState(null);

  if (!caseData) {
    return (
      <div className="investigation-loading">
        <div className="loading-spinner-large" />
        <p>Loading investigation board…</p>
      </div>
    );
  }

  const latestTranscript = transcripts?.[transcripts.length - 1]?.text || '';

  const handleAccuse = (accusation) => {
    onAccuse?.(accusation);
  };

  return (
    <div className="investigation-page">
      <div className="dot-grid-bg" />

      {/* Header */}
      <header className="investigation-header">
        <div className="inv-header-left">
          <span className="inv-chapter-label">CHAPTER</span>
          <h1 className="inv-title">{caseData.title || 'The Mystery'}</h1>
        </div>
        <div className="inv-header-center">
          <span className="inv-phase-badge">INVESTIGATION</span>
          <span className="inv-level">LEVEL — {caseData.difficulty?.toUpperCase()}</span>
        </div>
        <div className="inv-header-right">
          <div className={`detective-indicator compact ${isSpeaking ? 'speaking' : ''}`}>
            <span className="detective-dot" />
            <span>{isSpeaking ? 'Speaking…' : isConnected ? 'Listening' : 'Connecting…'}</span>
          </div>
        </div>
      </header>

      {/* Main 3-column layout */}
      <div className="investigation-body">

        {/* Left — evidence + voice */}
        <aside className="investigation-left">
          <EvidenceSheet
            clues={caseData.clues || []}
            highlightedIndex={highlightedClueIdx}
          />
          <VoicePanel
            isMicActive={isMicActive}
            isSpeaking={isSpeaking}
            isNonInterruptible={isNonInterruptible}
            isConnected={isConnected}
            lastTranscript={latestTranscript}
            onStartMic={onStartMic}
            onStopMic={onStopMic}
            onSendText={onSendText}
          />
        </aside>

        {/* Center — logic grid */}
        <section className="investigation-center">
          <LogicGrid
            caseData={caseData}
            gridState={gridState}
          />

          {/* Transcript feed */}
          {transcripts.length > 0 && (
            <div className="transcript-feed glass-panel">
              {transcripts.slice(-4).map((t, i) => (
                <div key={i} className={`transcript-line ${t.role}`}>
                  <span className="transcript-role">
                    {t.role === 'assistant' ? 'Louis' : 'You'}:
                  </span>
                  <span className="transcript-text">{t.text}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right — deduction panel */}
        <aside className="investigation-right">
          <DeductionPanel
            suspects={caseData.suspects || []}
            weapons={caseData.weapons || []}
            locations={caseData.locations || []}
            gridState={gridState}
            accusationReady={accusationReady}
            lastGridUpdate={lastGridUpdate}
            isSpeaking={isSpeaking}
            isNonInterruptible={isNonInterruptible}
            onAccuse={handleAccuse}
          />

          {/* Suspect quick reference */}
          <div className="suspect-ref glass-panel">
            <h4>Suspects</h4>
            {caseData.suspects?.map(s => (
              <div key={s.id} className="suspect-ref-item">
                {s.image_url ? (
                  <img src={s.image_url} alt={s.name} className="suspect-ref-img" />
                ) : (
                  <div className="suspect-ref-placeholder">{s.name?.[0]}</div>
                )}
                <div className="suspect-ref-info">
                  <div className="suspect-ref-name">{s.name}</div>
                  <div className="suspect-ref-traits">
                    {s.traits?.slice(0, 2).join(' · ')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
};

export default InvestigationPage;
