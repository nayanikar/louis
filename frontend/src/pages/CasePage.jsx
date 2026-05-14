import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import VoicePanel from '../components/VoicePanel';
import LogicGrid from '../components/LogicGrid';
import CenterPedestal from '../components/CenterPedestal';
import { useGameEngine } from '../hooks/useGameEngine';
import '../index.css';

const CasePage = () => {
  const location = useLocation();
  const difficulty = location.state?.difficulty || 'Easy';
  
  const [showModal, setShowModal] = useState(false);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoStatus, setVideoStatus] = useState('pending'); // 'pending' | 'done' | 'unavailable'

  const { 
      caseData, isLoading, error, gridState, detectiveMessage, 
      isCaseSolved, isRecording, generateNewCase, 
      sendTranscript, submitFinalAccusation, toggleRecording 
  } = useGameEngine();

  useEffect(() => {
     generateNewCase(difficulty).then((c) => {
        if (c) setShowModal(true);
     });
     // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [difficulty]);

  // Poll video status once the caseData is loaded
  useEffect(() => {
    if (!caseData?.case_id) return;
    let stopped = false;
    const poll = async () => {
      while (!stopped) {
        try {
          const res = await fetch(`http://localhost:8000/api/game/video_status/${caseData.case_id}`);
          const data = await res.json();
          if (data.status === 'done') {
            setVideoUrl(data.video_url);
            setVideoStatus('done');
            stopped = true;
          } else if (data.status === 'unavailable' || data.status === 'error') {
            setVideoStatus('unavailable');
            stopped = true;
          }
        } catch (e) {
          console.error('Video poll error', e);
        }
        // Wait 10 seconds between polls
        if (!stopped) await new Promise(r => setTimeout(r, 10000));
      }
    };
    poll();
    return () => { stopped = true; };
  }, [caseData?.case_id]);

  if (error) {
      return <div className="case-layout"><h2 style={{color: 'red'}}>Error: {error}</h2></div>;
  }

  if (isLoading || !caseData) {
      return (
          <div className="case-layout">
              <div className="main-content" style={{justifyContent: 'center', alignItems: 'center'}}>
                 <h2>Detective Louis is building the case file...</h2>
                 <p className="sub-text">Connecting to Vertex AI generation grid</p>
              </div>
          </div>
      );
  }

  return (
    <div className="case-layout">
        {showModal && (
            <div className="modal-overlay" onClick={() => setShowModal(false)}>
                <div className="modal-content glass-panel" onClick={e => e.stopPropagation()}>
                    <h2>{caseData.title || "The Mystery"}</h2>
                    <p style={{marginTop: '15px', lineHeight: '1.6', fontSize: '1.1rem'}}>{caseData.premise}</p>
                    <button className="start-button" style={{marginTop: '20px'}} onClick={() => setShowModal(false)}>Begin Investigation</button>
                </div>
            </div>
        )}

        <header className="case-header" style={{flexDirection: 'column', alignItems: 'center', gap: '5px'}}>
            <h1 
               className="chapter-title" 
               style={{cursor: 'pointer', margin: 0}}
               onClick={() => setShowModal(true)}
               title="Click to read premise"
            >
               {caseData.title || "The Mystery"} 
               <span style={{fontSize: '0.5em', verticalAlign: 'middle', marginLeft: '10px'}}>ℹ️</span>
            </h1>
            <div className="chapter-info" style={{marginTop: '0'}}>
                <span className="level-name">LEVEL — {difficulty.toUpperCase()}</span>
            </div>
        </header>

        <div className="main-content">
            <aside className="left-panel">
                <VoicePanel 
                    detectiveMessage={detectiveMessage} 
                    isRecording={isRecording} 
                    toggleRecording={toggleRecording} 
                    sendTranscript={sendTranscript} 
                />
                
                <div className="clues-panel glass-panel">
                    <h3>Investigation Notes</h3>
                    <ul className="clues-list">
                        {caseData.clues?.map((clue, idx) => (
                            <li key={idx} style={{marginBottom: '10px'}}>{clue}</li>
                        ))}
                    </ul>
                </div>
            </aside>

            <section className="center-panel">
                {videoStatus === 'done' && videoUrl ? (
                    <div className="video-box glass-panel" style={{padding: '10px', borderRadius: '12px', overflow: 'hidden'}}>
                        <video 
                            src={videoUrl} 
                            autoPlay loop muted 
                            style={{width: '100%', borderRadius: '8px', maxHeight: '320px', objectFit: 'cover'}}
                        />
                    </div>
                ) : videoStatus === 'pending' ? (
                    <div className="video-box glass-panel" style={{display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', minHeight:'200px', gap:'16px', padding:'30px'}}>
                        <div className="video-spinner" style={{width:'48px',height:'48px',border:'4px solid rgba(255,200,100,0.2)',borderTop:'4px solid #e8c56a',borderRadius:'50%',animation:'spin 1s linear infinite'}} />
                        <p style={{color:'#e8c56a', fontSize:'0.9rem', textAlign:'center', margin:0}}>Rendering Crime Scene Video...</p>
                        <p style={{color:'rgba(255,255,255,0.4)', fontSize:'0.75rem', textAlign:'center', margin:0}}>You can start investigating while this loads</p>
                    </div>
                ) : null}
                <CenterPedestal suspects={caseData.suspects} />
            </section>

            <aside className="right-panel">
                <div className="weapons-locations glass-panel">
                    <div className="section">
                        <h3>Weapons</h3>
                        <div className="card-grid">
                            {caseData.weapons?.map(w => (
                                <div key={w.id} className="entity-card" title={w.description}>{w.name}</div>
                            ))}
                        </div>
                    </div>
                    <div className="section">
                        <h3>Locations</h3>
                        <div className="card-grid">
                            {caseData.locations?.map(l => (
                                <div key={l.id} className="entity-card" title={l.description}>{l.name}</div>
                            ))}
                        </div>
                    </div>
                </div>
            </aside>
        </div>

        <footer className="bottom-panel glass-panel">
            <LogicGrid caseData={caseData} gridState={gridState} />
            
            <div className="final-accusation">
                <h3>Final Accusation</h3>
                <div className="accusation-inputs">
                    <select id="accuse-who">
                        <option value="">WHO (Murderer)</option>
                        {caseData.suspects?.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <select id="accuse-what">
                        <option value="">WHAT (Weapon)</option>
                        {caseData.weapons?.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                    <select id="accuse-where">
                        <option value="">WHERE (Location)</option>
                        {caseData.locations?.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                </div>
                <button 
                  className="submit-accusation" 
                  onClick={() => {
                      const who = document.getElementById('accuse-who').value;
                      const what = document.getElementById('accuse-what').value;
                      const where = document.getElementById('accuse-where').value;
                      if (!who || !what || !where) alert("Select all three fields!");
                      else submitFinalAccusation(who, what, where);
                  }}
                >Submit Case</button>
                {isCaseSolved && <h3 style={{color: 'green', marginTop: '10px'}}>CASE SOLVED!</h3>}
            </div>
        </footer>
    </div>
  );
};

export default CasePage;
