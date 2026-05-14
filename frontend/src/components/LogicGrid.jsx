
/**
 * LogicGrid — the central deduction grid for Phase C.
 * Renders a Murdle-style logic grid with suspects × weapons, suspects × locations,
 * and weapons × locations sub-grids.
 * State is driven from the backend via GridSolver tool calls.
 */
const CELL_SIZE = 34;

const LogicGrid = ({ caseData, gridState = {} }) => {
  if (!caseData) return null;

  const suspects = caseData.suspects?.map(s => s.name) || [];
  const weapons = caseData.weapons?.map(w => w.name) || [];
  const locations = caseData.locations?.map(l => l.name) || [];

  const getCellValue = (row, col) => {
    const key1 = `${row}|${col}`;
    const key2 = `${col}|${row}`;
    if (gridState[key1] !== undefined) return gridState[key1];
    if (gridState[key2] !== undefined) return gridState[key2];
    return null;
  };

  const renderCell = (row, col) => {
    const val = getCellValue(row, col);
    let symbol = '';
    let cls = 'grid-cell';
    if (val === true) { symbol = '○'; cls += ' truth-cell'; }
    else if (val === false) { symbol = '✕'; cls += ' false-cell'; }
    return (
      <div key={`${row}-${col}`} className={cls} style={{ width: CELL_SIZE, height: CELL_SIZE }}>
        {symbol}
      </div>
    );
  };

  const renderSubGrid = (rows, cols) => (
    <div
      className="sub-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${cols.length}, ${CELL_SIZE}px)`,
        gridTemplateRows: `repeat(${rows.length}, ${CELL_SIZE}px)`,
        border: '1px solid rgba(255,255,255,0.12)',
      }}
    >
      {rows.flatMap(r => cols.map(c => renderCell(r, c)))}
    </div>
  );

  const abbr = (name, len = 9) => name.length > len ? name.slice(0, len) + '…' : name;

  return (
    <div className="logic-grid-container">
      <div className="grid-header">
        <h3>Logic Grid</h3>
        <span className="grid-hint">Updated automatically from your deductions</span>
      </div>

      <div className="grid-scroll-wrapper">
        <div className="grid-layout">
          {/* Top header: blank + weapon labels + location labels */}
          <div className="grid-corner-spacer" />
          <div className="grid-col-headers" style={{ display: 'flex' }}>
            {[...weapons, ...locations].map(name => (
              <div
                key={name}
                className="col-label"
                style={{ width: CELL_SIZE }}
                title={name}
              >
                <span>{abbr(name, 6)}</span>
              </div>
            ))}
          </div>

          {/* Suspect rows */}
          <div className="grid-row-labels">
            {suspects.map(s => (
              <div key={s} className="row-label" style={{ height: CELL_SIZE }} title={s}>
                {abbr(s, 11)}
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 2 }}>
            {renderSubGrid(suspects, weapons)}
            {renderSubGrid(suspects, locations)}
          </div>

          {/* Weapon rows */}
          <div className="grid-row-labels">
            {weapons.map(w => (
              <div key={w} className="row-label" style={{ height: CELL_SIZE }} title={w}>
                {abbr(w, 11)}
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 2 }}>
            <div
              className="sub-grid blocked"
              style={{
                width: weapons.length * CELL_SIZE,
                height: weapons.length * CELL_SIZE,
                background: 'rgba(0,0,0,0.25)',
                border: '1px solid rgba(255,255,255,0.05)',
              }}
            />
            {renderSubGrid(weapons, locations)}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LogicGrid;
