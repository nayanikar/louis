import { useState, useEffect } from 'react';

/**
 * DeductionPanel — right panel in Phase C.
 * Shows WHO / WHAT / WHERE slots that get filled by voice or manually.
 * Includes final "Test Accusation" button.
 * Matches the accusation card from the design mocks.
 */
const DeductionPanel = ({
  suspects = [],
  weapons = [],
  locations = [],
  gridState = {},
  accusationReady = false,
  onAccuse,
  isSpeaking = false,
  isNonInterruptible = false,
  lastGridUpdate = null,
}) => {
  const [who, setWho] = useState('');
  const [what, setWhat] = useState('');
  const [where, setWhere] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);

  useEffect(() => {
    if (!accusationReady) return;
    const findTrueMatch = (items1, items2) => {
      for (const i1 of items1) {
        for (const i2 of items2) {
          const key1 = `${i1}|${i2}`;
          const key2 = `${i2}|${i1}`;
          if (gridState[key1] === true || gridState[key2] === true) return { i1, i2 };
        }
      }
      return null;
    };

    const suspectNames = suspects.map(s => s.name);
    const weaponNames = weapons.map(w => w.name);
    const locationNames = locations.map(l => l.name);

    const sw = findTrueMatch(suspectNames, weaponNames);
    const sl = findTrueMatch(suspectNames, locationNames);
    const wl = findTrueMatch(weaponNames, locationNames);

    if (sw) { setWho(sw.i1); setWhat(sw.i2); }
    if (sl) { setWhere(sl.i2); }
    if (wl && !what) { setWhat(wl.i1); setWhere(wl.i2); }
  }, [accusationReady, gridState, suspects, weapons, locations, who, what, where]);

  const handleSubmit = () => {
    if (!who || !what || !where) return;
    setShowConfirm(false);
    onAccuse?.({ who, what, where });
  };

  const isReady = who && what && where;

  return (
    <div className="deduction-panel glass-panel">
      <div className="deduction-header">
        <h3>Accusation</h3>
        {accusationReady && (
          <span className="accusation-badge">GRID COMPLETE</span>
        )}
      </div>

      {lastGridUpdate && (
        <div className={`grid-flash ${lastGridUpdate.contradiction ? 'contradiction' : 'success'}`}>
          {lastGridUpdate.contradiction
            ? `✗ Contradiction: ${lastGridUpdate.item1} ↔ ${lastGridUpdate.item2}`
            : `✓ ${lastGridUpdate.item1} ${lastGridUpdate.isPositive ? '=' : '≠'} ${lastGridUpdate.item2}`}
        </div>
      )}

      <div className="deduction-slots">
        <div className="deduction-slot">
          <label>WHO?</label>
          <select value={who} onChange={e => setWho(e.target.value)}>
            <option value="">— Select Suspect —</option>
            {suspects.map(s => (
              <option key={s.id} value={s.name}>{s.name}</option>
            ))}
          </select>
        </div>

        <div className="deduction-slot">
          <label>WHAT?</label>
          <select value={what} onChange={e => setWhat(e.target.value)}>
            <option value="">— Select Weapon —</option>
            {weapons.map(w => (
              <option key={w.id} value={w.name}>{w.name}</option>
            ))}
          </select>
        </div>

        <div className="deduction-slot">
          <label>WHERE?</label>
          <select value={where} onChange={e => setWhere(e.target.value)}>
            <option value="">— Select Location —</option>
            {locations.map(l => (
              <option key={l.id} value={l.name}>{l.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="deduction-voice-hint">
        {isNonInterruptible ? (
          <span className="non-interruptible-note">Narrating… please wait</span>
        ) : isSpeaking ? (
          <span className="detective-speaking-note">Detective is speaking…</span>
        ) : (
          <span>Say your deduction or use the dropdowns above</span>
        )}
      </div>

      {!showConfirm ? (
        <button
          className={`accuse-btn ${isReady ? 'ready' : 'not-ready'}`}
          onClick={() => isReady && setShowConfirm(true)}
          disabled={!isReady}
        >
          Test Accusation
        </button>
      ) : (
        <div className="confirm-accusation">
          <p className="confirm-text">
            You accuse <strong>{who}</strong> with the <strong>{what}</strong> in the <strong>{where}</strong>.
          </p>
          <div className="confirm-buttons">
            <button className="confirm-yes" onClick={handleSubmit}>Confirm</button>
            <button className="confirm-no" onClick={() => setShowConfirm(false)}>Review</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default DeductionPanel;
