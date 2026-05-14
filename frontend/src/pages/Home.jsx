import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

const LEVELS = [
  {
    id: 'easy',
    label: 'EASY',
    sub: '3 Suspects · 3 Weapons · 3 Locations',
    desc: 'A straightforward case. Good for warming up the grey cells.',
  },
  {
    id: 'medium',
    label: 'MEDIUM',
    sub: '4 Suspects · 4 Weapons · 4 Locations',
    desc: 'The fog thickens. Expect a few red herrings along the way.',
  },
  {
    id: 'hard',
    label: 'HARD',
    sub: '5 Suspects · 5 Weapons · 5 Locations',
    desc: 'A labyrinth of lies. Only the sharpest mind will prevail.',
  },
];

const Home = ({ onStartCase }) => {
  const [selectedLevel, setSelectedLevel] = useState('easy');
  const [isLoading, setIsLoading] = useState(false);
  const [titleChars, setTitleChars] = useState('');
  const navigate = useNavigate();

  // Typewriter effect for title
  const fullTitle = 'NEURAL DETECTIVES';
  useEffect(() => {
    let i = 0;
    setTitleChars('');
    const interval = setInterval(() => {
      i++;
      setTitleChars(fullTitle.slice(0, i));
      if (i >= fullTitle.length) clearInterval(interval);
    }, 80);
    return () => clearInterval(interval);
  }, []);

  const handleStart = async () => {
    setIsLoading(true);
    try {
      const caseData = await onStartCase(selectedLevel);
      if (caseData) {
        navigate('/narration', { state: { caseId: caseData.case_id, difficulty: selectedLevel } });
      }
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="home-page">
      <div className="dot-grid-bg" />

      <div className="home-content">
        <div className="home-logo-area">
          <div className="home-eyebrow">CASE FILE — OPEN</div>
          <h1 className="home-title">
            {titleChars}
            <span className="cursor-blink">|</span>
          </h1>
          <p className="home-subtitle">A noir mystery. A voice in the dark. Solve the case.</p>
        </div>

        <div className="level-selector">
          <div className="level-selector-label">SELECT CASE LEVEL</div>
          <div className="level-pills">
            {LEVELS.map((lvl) => (
              <button
                key={lvl.id}
                className={`level-pill ${selectedLevel === lvl.id ? 'selected' : ''}`}
                onClick={() => setSelectedLevel(lvl.id)}
                disabled={isLoading}
              >
                <span className="pill-label">{lvl.label}</span>
                <span className="pill-sub">{lvl.sub}</span>
              </button>
            ))}
          </div>

          <div className="level-detail glass-panel">
            <p>{LEVELS.find(l => l.id === selectedLevel)?.desc}</p>
          </div>
        </div>

        <button
          className={`solve-btn ${isLoading ? 'loading' : ''}`}
          onClick={handleStart}
          disabled={isLoading}
        >
          {isLoading ? (
            <span className="btn-loading">
              <span className="btn-spinner" />
              Building the case file…
            </span>
          ) : (
            'SOLVE A CASE'
          )}
        </button>

        <div className="home-footer-note">
          Speak to Detective Louis. He is listening.
        </div>
      </div>

      {/* Decorative noir elements */}
      <div className="home-corner top-left">✦</div>
      <div className="home-corner top-right">✦</div>
      <div className="home-corner bottom-left">✦</div>
      <div className="home-corner bottom-right">✦</div>
    </div>
  );
};

export default Home;
