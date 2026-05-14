import { useEffect, useRef, useState } from 'react';

/**
 * SkillScoreCard — animated circular progress score card for Phase D.
 * Animates from 0 to the target score on mount.
 */
const SkillScoreCard = ({ skill, score, description, delay = 0, color = 'var(--accent-gold)' }) => {
  const [displayScore, setDisplayScore] = useState(0);
  const animRef = useRef(null);

  useEffect(() => {
    const timeout = setTimeout(() => {
      const duration = 1200;
      const startTime = performance.now();

      const animate = (now) => {
        const elapsed = now - startTime;
        const progress = Math.min(elapsed / duration, 1);
        // Ease out cubic
        const eased = 1 - Math.pow(1 - progress, 3);
        setDisplayScore(Math.round(eased * score));
        if (progress < 1) {
          animRef.current = requestAnimationFrame(animate);
        }
      };
      animRef.current = requestAnimationFrame(animate);
    }, delay);

    return () => {
      clearTimeout(timeout);
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [score, delay]);

  const circumference = 2 * Math.PI * 36; // r=36
  const strokeDash = (displayScore / 100) * circumference;
  const grade = score >= 85 ? 'S' : score >= 70 ? 'A' : score >= 55 ? 'B' : score >= 40 ? 'C' : 'D';

  return (
    <div className="skill-card glass-panel">
      <div className="skill-ring-wrapper">
        <svg viewBox="0 0 80 80" className="skill-ring-svg">
          <circle
            cx="40" cy="40" r="36"
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="6"
          />
          <circle
            cx="40" cy="40" r="36"
            fill="none"
            stroke={color}
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={`${strokeDash} ${circumference}`}
            strokeDashoffset="0"
            transform="rotate(-90 40 40)"
            style={{ transition: 'stroke-dasharray 0.05s linear', filter: `drop-shadow(0 0 6px ${color})` }}
          />
        </svg>
        <div className="skill-score-center">
          <span className="skill-score-value">{displayScore}</span>
          <span className="skill-grade" style={{ color }}>{grade}</span>
        </div>
      </div>

      <div className="skill-info">
        <div className="skill-name">{skill}</div>
        <div className="skill-desc">{description}</div>
      </div>
    </div>
  );
};

export default SkillScoreCard;
