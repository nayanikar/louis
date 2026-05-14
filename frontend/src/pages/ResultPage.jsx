import { useNavigate } from 'react-router-dom';
import SkillScoreCard from '../components/SkillScoreCard';

const SKILL_DEFS = [
  {
    key: 'memory',
    label: 'Memory',
    description: 'Clue retention & detail recall accuracy',
    color: '#6b8fa3',
  },
  {
    key: 'logical_consistency',
    label: 'Logical Consistency',
    description: 'Deductions made without contradicting prior facts',
    color: 'var(--accent-gold)',
  },
  {
    key: 'deduction_accuracy',
    label: 'Deduction Accuracy',
    description: 'Percentage of the grid correctly resolved',
    color: '#a3956b',
  },
  {
    key: 'investigative_judgment',
    label: 'Investigative Judgment',
    description: 'Quality and efficiency of the investigation',
    color: '#6b8fa3',
  },
];

/**
 * ResultPage — Phase D
 *
 * Shows the accusation verdict and 4 animated skill score cards.
 */
const ResultPage = ({ caseData, caseResult, onPlayAgain }) => {
  const navigate = useNavigate();

  const correct = caseResult?.correct ?? false;
  const accusation = caseResult?.accusation;
  const solution = caseResult?.solution;
  const scores = caseResult?.scores || {};

  const handlePlayAgain = () => {
    onPlayAgain?.();
    navigate('/');
  };

  const overallScore = Object.values(scores).length
    ? Math.round(Object.values(scores).reduce((a, b) => a + b, 0) / Object.values(scores).length)
    : 0;

  return (
    <div className="result-page">
      <div className="dot-grid-bg" />

      <div className="result-content">
        {/* Verdict banner */}
        <div className={`verdict-banner ${correct ? 'correct' : 'incorrect'}`}>
          <div className="verdict-stamp">
            {correct ? 'CASE CLOSED' : 'CASE OPEN'}
          </div>
          <h1 className="verdict-title">
            {correct
              ? 'Brilliant work, Detective.'
              : 'The culprit escapes… for now.'}
          </h1>
          <p className="verdict-sub">
            {correct
              ? `You cracked "${caseData?.title || 'the case'}". The truth was laid bare.`
              : `"${caseData?.title || 'The case'}" remains unsolved. Study the evidence more carefully next time.`}
          </p>
        </div>

        {/* Accusation vs solution comparison */}
        {accusation && solution && (
          <div className="result-compare glass-panel">
            <div className="compare-col">
              <div className="compare-label">YOUR ACCUSATION</div>
              <div className={`compare-item ${accusation.who === solution.who ? 'match' : 'mismatch'}`}>
                <span className="compare-role">WHO</span>
                <span className="compare-value">{accusation.who}</span>
              </div>
              <div className={`compare-item ${accusation.what === solution.what ? 'match' : 'mismatch'}`}>
                <span className="compare-role">WHAT</span>
                <span className="compare-value">{accusation.what}</span>
              </div>
              <div className={`compare-item ${accusation.where === solution.where ? 'match' : 'mismatch'}`}>
                <span className="compare-role">WHERE</span>
                <span className="compare-value">{accusation.where}</span>
              </div>
            </div>
            {!correct && (
              <div className="compare-divider">vs</div>
            )}
            {!correct && (
              <div className="compare-col solution">
                <div className="compare-label">THE TRUTH</div>
                <div className="compare-item match">
                  <span className="compare-role">WHO</span>
                  <span className="compare-value">{solution.who}</span>
                </div>
                <div className="compare-item match">
                  <span className="compare-role">WHAT</span>
                  <span className="compare-value">{solution.what}</span>
                </div>
                <div className="compare-item match">
                  <span className="compare-role">WHERE</span>
                  <span className="compare-value">{solution.where}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Overall score */}
        <div className="overall-score-area">
          <div className="overall-label">OVERALL DETECTIVE RATING</div>
          <div className="overall-score">{overallScore}<span className="overall-denom">/100</span></div>
        </div>

        {/* Skill score cards */}
        <div className="skill-grid">
          {SKILL_DEFS.map((def, idx) => (
            <SkillScoreCard
              key={def.key}
              skill={def.label}
              score={scores[def.key] ?? 0}
              description={def.description}
              color={def.color}
              delay={idx * 200}
            />
          ))}
        </div>

        {/* Actions */}
        <div className="result-actions">
          <button className="solve-btn" onClick={handlePlayAgain}>
            New Case
          </button>
          <button
            className="secondary-btn"
            onClick={() => navigate('/investigate', { replace: true })}
          >
            Review Board
          </button>
        </div>
      </div>
    </div>
  );
};

export default ResultPage;
