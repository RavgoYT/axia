// ── Label collision layout ───────────────────────────────────────────────────
// Greedy point-feature labeling: for each label (in input order) we try a
// ring of candidate positions around its anchor point and keep the first one
// that doesn't collide with (a) labels already placed, (b) any point marker,
// (c) any polyline segment (the connecting lines of "line" chart series), or
// (d) the plot bounds. If every candidate collides we fall back to the
// least-bad candidate by score, so a label is never silently dropped.
//
// Why greedy instead of a global optimizer (simulated annealing etc.): our
// charts label tens of points, not thousands, and the greedy pass is O(n² ·
// candidates) with tiny constants — imperceptible per frame — while producing
// the "dodge the line and the neighbour" behavior the reference chart shows.

// Axis-aligned rect overlap. Rects are {x, y, w, h} with x/y = top-left.
function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function pointInRect(px, py, r) {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

// Segment/segment intersection via orientation tests (no division → robust).
function segsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const o = (px, py, qx, qy, rx, ry) => {
    const v = (qy - py) * (rx - qx) - (qx - px) * (ry - qy);
    return v > 0 ? 1 : v < 0 ? -1 : 0;
  };
  const o1 = o(ax, ay, bx, by, cx, cy);
  const o2 = o(ax, ay, bx, by, dx, dy);
  const o3 = o(cx, cy, dx, dy, ax, ay);
  const o4 = o(cx, cy, dx, dy, bx, by);
  return o1 !== o2 && o3 !== o4;
}

// True if segment (ax,ay)-(bx,by) touches rect r: either an endpoint is
// inside, or the segment crosses one of the four edges.
function segIntersectsRect(ax, ay, bx, by, r) {
  if (pointInRect(ax, ay, r) || pointInRect(bx, by, r)) return true;
  const x2 = r.x + r.w, y2 = r.y + r.h;
  return (
    segsIntersect(ax, ay, bx, by, r.x, r.y, x2, r.y) ||   // top
    segsIntersect(ax, ay, bx, by, x2, r.y, x2, y2) ||     // right
    segsIntersect(ax, ay, bx, by, r.x, y2, x2, y2) ||     // bottom
    segsIntersect(ax, ay, bx, by, r.x, r.y, r.x, y2)      // left
  );
}

// Candidate offsets around the anchor, in preference order. `d` is the
// clearance from the marker. Preference: above first (matches the common
// convention in the reference charts), then below, then the diagonals and
// sides — diagonals read better than pure left/right for line charts because
// they clear both the marker and a roughly-horizontal connecting line.
function candidates(d) {
  return [
    { dx: 0,        dy: -d,       align: 'center', baseline: 'bottom' }, // above
    { dx: 0,        dy: d,        align: 'center', baseline: 'top'    }, // below
    { dx: d * 0.8,  dy: -d * 0.8, align: 'left',   baseline: 'bottom' }, // above-right
    { dx: -d * 0.8, dy: -d * 0.8, align: 'right',  baseline: 'bottom' }, // above-left
    { dx: d * 0.8,  dy: d * 0.8,  align: 'left',   baseline: 'top'    }, // below-right
    { dx: -d * 0.8, dy: d * 0.8,  align: 'right',  baseline: 'top'    }, // below-left
    { dx: d + 2,    dy: 0,        align: 'left',   baseline: 'middle' }, // right
    { dx: -(d + 2), dy: 0,        align: 'right',  baseline: 'middle' }, // left
  ];
}

// Convert an anchored text position into its bounding rect.
function boxFor(px, py, w, h, cand) {
  let x = px + cand.dx, y = py + cand.dy;
  if (cand.align === 'center') x -= w / 2;
  else if (cand.align === 'right') x -= w;
  if (cand.baseline === 'middle') y -= h / 2;
  else if (cand.baseline === 'bottom') y -= h;
  return { x, y, w, h };
}

/**
 * placeLabels — compute non-colliding positions for a set of point labels.
 *
 * @param {Object}   args
 * @param {Array}    args.items     [{ x, y, text, w, h }] anchors in pixel
 *                                  space with pre-measured text extents.
 * @param {Array}    args.points    [{ x, y, r }] all markers labels must
 *                                  dodge (including unlabeled ones).
 * @param {Array}    args.segments  [[x1,y1,x2,y2], ...] polyline segments.
 * @param {Object}   args.bounds    { x, y, w, h } plot area; labels are kept
 *                                  inside (soft — heavily penalized, so edge
 *                                  points still get a label).
 * @param {number}   [args.clearance=11] marker-to-text gap in px.
 * @returns {Array}  [{ x, y, align, baseline }] one entry per item, where
 *                   x/y is the canvas draw position for the given
 *                   textAlign/textBaseline pair.
 */
export function placeLabels({ items, points = [], segments = [], bounds, clearance = 11 }) {
  const placed = [];   // boxes already committed — later labels must dodge them
  const out = [];
  const cands = candidates(clearance);

  for (const it of items) {
    let best = null, bestScore = Infinity;

    for (let ci = 0; ci < cands.length; ci++) {
      const cand = cands[ci];
      const box = boxFor(it.x, it.y, it.w, it.h, cand);

      // Score = weighted collision count. Placed-label overlap is worst
      // (unreadable), out-of-bounds next, then marker hits, then line hits.
      // The tiny `ci` term breaks ties toward earlier (preferred) candidates.
      let score = ci * 0.01;
      for (const p of placed) if (rectsOverlap(box, p)) score += 1000;
      if (bounds) {
        if (box.x < bounds.x || box.y < bounds.y ||
            box.x + box.w > bounds.x + bounds.w ||
            box.y + box.h > bounds.y + bounds.h) score += 500;
      }
      for (const pt of points) {
        // Skip the label's own anchor marker only when the candidate box
        // has already cleared it; expanding by r treats markers as rects.
        const expanded = { x: box.x - pt.r, y: box.y - pt.r, w: box.w + pt.r * 2, h: box.h + pt.r * 2 };
        if (pointInRect(pt.x, pt.y, expanded)) score += 40;
      }
      for (const s of segments) {
        if (segIntersectsRect(s[0], s[1], s[2], s[3], box)) score += 12;
      }

      if (score < bestScore) { bestScore = score; best = { box, cand }; }
      if (score < 0.5) break; // clean placement — no need to test the rest
    }

    placed.push(best.box);
    out.push({
      x: it.x + best.cand.dx,
      y: it.y + best.cand.dy,
      align: best.cand.align,
      baseline: best.cand.baseline,
    });
  }
  return out;
}
