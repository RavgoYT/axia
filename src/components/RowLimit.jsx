import { useState } from 'react';

// Row tables render one text input per cell, so a 4,000-row series means
// ~20,000 live inputs and a frozen tab. Tables show the first ROW_PAGE rows
// and grow on request; the chart always uses every row regardless.
export const ROW_PAGE = 100;

export function useRowLimit() {
  return useState(ROW_PAGE);
}

export function RowLimitBar({ total, limit, setLimit }) {
  if (total <= limit) return null;
  const more = Math.min(500, total - limit);
  return (
    <div className="row-limit-bar">
      <span>showing {limit.toLocaleString()} of {total.toLocaleString()} rows · the chart uses all of them</span>
      <button className="link-btn" onClick={() => setLimit(limit + more)}>show {more} more</button>
      <button className="link-btn" onClick={() => setLimit(total)} title="Large tables can be slow to edit">show all</button>
    </div>
  );
}
