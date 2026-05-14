import { useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, useNavigate } from 'react-router-dom';
import Home from './pages/Home';
import NarrationPage from './pages/NarrationPage';
import InvestigationPage from './pages/InvestigationPage';
import ResultPage from './pages/ResultPage';
import { useGameEngine } from './hooks/useGameEngine';
import { useLiveVoice } from './hooks/useLiveVoice';

/**
 * GameShell — wraps the entire game state and live voice session.
 * Renders the correct page based on current phase.
 * Connects live voice to the game engine's event handler.
 */
function GameShell() {
  const navigate = useNavigate();

  const {
    phase,
    caseData,
    isLoading,
    error,
    narrationSegmentIndex,
    activeEntityId,
    comicPanelUrls,
    gridState,
    lastGridUpdate,
    accusationReady,
    caseResult,
    transcripts,
    generateNewCase,
    handleLiveEvent,
    enterInvestigation,
    setPhase,
  } = useGameEngine();

  const {
    isConnected,
    isMicActive,
    isSpeaking,
    isNonInterruptible,
    connectionError,
    connect,
    disconnect,
    startMic,
    stopMic,
    sendText,
    advancePhase,
    enterPhaseC,
  } = useLiveVoice({
    caseId: caseData?.case_id,
    onEvent: handleLiveEvent,
  });

  // Connect to live WS when caseData arrives
  useEffect(() => {
    if (caseData?.case_id) {
      connect(caseData.case_id);
    }
    return () => {
      disconnect();
    };
  }, [caseData?.case_id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-navigate when phase changes
  useEffect(() => {
    if (phase === 'B_narration' || phase === 'B_briefing') {
      if (!window.location.pathname.includes('/narration')) {
        navigate('/narration');
      }
    } else if (phase === 'C') {
      navigate('/investigate');
    } else if (phase === 'D') {
      navigate('/result');
    }
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle accusation submission via voice
  const handleAccuse = (accusation) => {
    sendText(`I am making my final accusation. ${accusation.who} did it with the ${accusation.what} in the ${accusation.where}.`);
  };

  // Handle entering investigation from narration page
  const handleEnterInvestigation = () => {
    enterInvestigation();
    enterPhaseC();
    navigate('/investigate');
  };

  if (error || connectionError) {
    return (
      <div className="error-screen">
        <div className="dot-grid-bg" />
        <div className="error-content glass-panel">
          <h2>Something went wrong</h2>
          <p>{error || connectionError}</p>
          <button className="solve-btn" onClick={() => navigate('/')}>Return to Lobby</button>
        </div>
      </div>
    );
  }

  const sharedVoiceProps = {
    isMicActive,
    isSpeaking,
    isNonInterruptible,
    isConnected,
    onStartMic: startMic,
    onStopMic: stopMic,
    onSendText: sendText,
  };

  return (
    <Routes>
      <Route
        path="/"
        element={
          <Home
            onStartCase={async (difficulty) => {
              const c = await generateNewCase(difficulty);
              return c;
            }}
          />
        }
      />
      <Route
        path="/narration"
        element={
          isLoading ? (
            <div className="loading-screen">
              <div className="dot-grid-bg" />
              <div className="loading-content">
                <div className="loading-spinner-large" />
                <p className="loading-text">Detective Louis is assembling the case…</p>
                <p className="loading-sub">Connecting to Vertex AI</p>
              </div>
            </div>
          ) : caseData ? (
            <NarrationPage
              caseData={caseData}
              phase={phase}
              narrationSegmentIndex={narrationSegmentIndex}
              activeEntityId={activeEntityId}
              comicPanelUrls={comicPanelUrls}
              {...sharedVoiceProps}
              onAdvancePhase={advancePhase}
              onEnterInvestigation={handleEnterInvestigation}
            />
          ) : (
            <div className="loading-screen">
              <div className="dot-grid-bg" />
              <div className="loading-content">
                <p>No case loaded. <a href="/" onClick={(e) => { e.preventDefault(); navigate('/'); }}>Return to lobby.</a></p>
              </div>
            </div>
          )
        }
      />
      <Route
        path="/investigate"
        element={
          caseData ? (
            <InvestigationPage
              caseData={caseData}
              gridState={gridState}
              lastGridUpdate={lastGridUpdate}
              accusationReady={accusationReady}
              transcripts={transcripts}
              {...sharedVoiceProps}
              onAccuse={handleAccuse}
            />
          ) : (
            <div className="loading-screen">
              <div className="dot-grid-bg" />
              <div className="loading-content">
                <p>No active case. <a href="/" onClick={(e) => { e.preventDefault(); navigate('/'); }}>Start one.</a></p>
              </div>
            </div>
          )
        }
      />
      <Route
        path="/result"
        element={
          <ResultPage
            caseData={caseData}
            caseResult={caseResult}
            onPlayAgain={() => {
              disconnect();
              setPhase('A');
            }}
          />
        }
      />
    </Routes>
  );
}

function App() {
  return (
    <Router>
      <GameShell />
    </Router>
  );
}

export default App;
