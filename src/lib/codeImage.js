// ── Code tab: model + renderer ───────────────────────────────────────────────
// A code tab is a chart type like the table: the graph's title, subtitle,
// background, label color, type sizes and alignment (so its style profile)
// all apply, and the card holds a highlighted snippet instead of a plot.
//
// drawCodeCanvas() draws the code panel. The on-screen CodePanel shows that
// exact canvas, and composeExportCanvas (exporters.js) puts the graph's title
// and subtitle above it, the same way it does for charts and tables, so the
// screen and the PNG always match.
//
//   ┌──────────────────────────────────────────┐
//   │  1  int main(void) {          C · 3 LINES │
//   │  2  ┊   return 0;                         │  ← highlighted line: soft
//   │  3  }                                     │     accent band + bar
//   └──────────────────────────────────────────┘

import { LANGUAGES, tokenize, prepareCode, indentLevels, detectIndentUnit, detectLanguage, parseLineSet } from './codeHighlight';

export function defaultCode() {
  return {
    text: '',
    lang: 'auto',          // 'auto' or a LANGUAGES id
    lineNumbers: true,
    startLine: 1,          // the first line's number (match the real file)
    highlight: '',         // lines to highlight, "3-5, 9"
    guides: true,          // dotted lines from each bracket to its partner
    bracketColors: true,   // color brackets (and their guides) by depth
    showTag: true,         // "C · 42 LINES" in the corner
    dedent: true,          // strip the indent every line shares
    accent: '#db6e42',     // highlight band + bar
  };
}

export function codeLang(code) {
  const c = code || defaultCode();
  return c.lang && c.lang !== 'auto' ? c.lang : detectLanguage(c.text);
}

// "3, 4, 5, 9" ← Set {3,4,5,9}: the inverse of parseLineSet, so clicking
// lines and typing ranges edit the same field
export function formatLineSet(set) {
  const xs = [...set].filter(n => Number.isFinite(n)).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < xs.length; i++) {
    let j = i;
    while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
    out.push(j > i ? `${xs[i]}-${xs[j]}` : `${xs[i]}`);
    i = j;
  }
  return out.join(', ');
}

// ── Colors ──
// Syntax colors come in a light and a dark set, picked from the chart
// background's own luminance (not the UI theme), the same rule every other
// thing drawn on the chart follows. The panel, rules and highlight band are
// mixed from the background so they sit right on any profile's color.
const SYNTAX = {
  light: {
    text: '#1d1c1a', comment: '#8b8b84', keyword: '#b65732', string: '#418b67', number: '#a86f12',
    type: '#2b7a86', function: '#3b62a3', constant: '#8f4fa0', preproc: '#9a6a3c', decorator: '#9a6a3c',
    punct: '#5f5f59', brackets: ['#cc785c', '#418b67', '#bf892e', '#3b62a3'],
  },
  dark: {
    text: '#ecebe6', comment: '#8d8d87', keyword: '#e39e7f', string: '#79c8a3', number: '#f1ca78',
    type: '#7cc4cf', function: '#8fb4ea', constant: '#d29ad8', preproc: '#d4a27f', decorator: '#d4a27f',
    punct: '#b7b7b1', brackets: ['#e39e7f', '#79c8a3', '#f1ca78', '#8fb4ea'],
  },
};

function rgb(hex) {
  const h = String(hex || '#ffffff').replace('#', '');
  const f = h.length === 3 ? h.split('').map(c => c + c).join('') : h.slice(0, 6);
  return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16) || 0);
}
function lum(hex) {
  const [r, g, b] = rgb(hex).map(c => c / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
// t = 0 gives a, t = 1 gives b
function mix(a, b, t) {
  const A = rgb(a), B = rgb(b);
  return '#' + A.map((x, i) => Math.round(x + (B[i] - x) * t).toString(16).padStart(2, '0')).join('');
}

export function codeColors(bg, labelHex, accent) {
  const dark = lum(bg) < 0.35;
  const S = SYNTAX[dark ? 'dark' : 'light'];
  const acc = accent || '#db6e42';
  return {
    ...S,
    dark,
    bg,
    panel: mix(bg, S.text, dark ? 0.05 : 0.025),
    border: mix(bg, S.text, dark ? 0.12 : 0.09),
    muted: labelHex || (dark ? '#a3a39e' : '#5d5c58'),
    faint: mix(bg, S.text, dark ? 0.32 : 0.30),
    band: mix(bg, acc, dark ? 0.15 : 0.13),
    bandHover: mix(bg, acc, dark ? 0.10 : 0.06),
    bandBar: acc,
    bandNum: acc,
  };
}

const MONO = "'IBM Plex Mono', ui-monospace, Menlo, Consolas, monospace";

// Canvas text silently falls back to a system font if a web font isn't
// loaded yet, so wait for every face the panel uses before drawing.
export async function ensureCodeFonts(fontSize = 14) {
  if (!document.fonts?.load) return;
  const px = `${Math.round(fontSize)}px`;
  await Promise.all([
    document.fonts.load(`400 ${px} 'IBM Plex Mono'`),
    document.fonts.load(`500 ${px} 'IBM Plex Mono'`),
    document.fonts.load(`italic 400 ${px} 'IBM Plex Mono'`),
  ].map(p => p.catch(() => null)));
}

function tokenFont(type, size) {
  if (type === 'comment') return `italic 400 ${size}px ${MONO}`;
  if (type === 'keyword' || type === 'preproc') return `500 ${size}px ${MONO}`;
  return `400 ${size}px ${MONO}`;
}

function dotted(ctx, x, y0, y1, color, s) {
  if (y1 - y0 < 2 * s) return;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1, s);
  ctx.setLineDash([1.2 * s, 3.2 * s]);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(Math.round(x) + 0.5, y0);
  ctx.lineTo(Math.round(x) + 0.5, y1);
  ctx.stroke();
  ctx.restore();
}

/**
 * drawCodeCanvas(code, colors, { scale, fontSize, minWidth, hoverLine })
 * → canvas with ._scale (device px per CSS px) and ._layout, which the
 * on-screen panel uses to turn a click into a line number.
 */
export function drawCodeCanvas(code, C, { scale = 2, fontSize = 14, minWidth = 0, hoverLine = null } = {}) {
  const c = { ...defaultCode(), ...(code || {}) };
  const s = scale;
  const size = fontSize * s;
  const lang = codeLang(c);
  const text = prepareCode(c.text || '', { tabWidth: 4, dedent: c.dedent !== false });
  const rawLines = text.split('\n');
  const { lines, pairs, indentGuides } = tokenize(text, lang);
  const startLine = Math.max(0, Math.floor(Number(c.startLine) || 0));
  const highlight = parseLineSet(c.highlight);

  const meas = document.createElement('canvas').getContext('2d');
  meas.font = tokenFont('plain', size);
  const charW = meas.measureText('M').width;

  const lineH = Math.round(size * 1.62);
  const padY = 14 * s, padX = 18 * s;
  const lastNum = startLine + Math.max(0, lines.length - 1);
  const gutterW = c.lineNumbers ? Math.ceil(String(lastNum).length * charW + 22 * s) : 0;

  let codeW = 0;
  for (const toks of lines) {
    let w = 0;
    for (const t of toks) { meas.font = tokenFont(t.type, size); w += meas.measureText(t.text).width; }
    codeW = Math.max(codeW, w);
  }

  // language tag, top right inside the panel
  const tagPx = 9 * s;
  const tag = c.showTag
    ? `${(LANGUAGES[lang] || LANGUAGES.plaintext).label} · ${lines.length} line${lines.length === 1 ? '' : 's'}`.toUpperCase()
    : '';
  meas.font = `500 ${tagPx}px ${MONO}`;
  const tagW = tag ? meas.measureText(tag).width + tag.length * 0.12 * tagPx : 0;
  const tagRoom = tag ? tagW + 28 * s : 0;

  // the tag gets its own strip above the first line, so it never sits on code
  const padTop = tag ? padY + 14 * s : padY;
  const W = Math.ceil(Math.max(minWidth * s, gutterW + padX * 2 + codeW, tagRoom + padX));
  const H = Math.ceil(padTop + padY + lines.length * lineH);

  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  cv._scale = s;
  const ctx = cv.getContext('2d');

  // panel
  ctx.fillStyle = C.panel;
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, 10 * s); ctx.fill();
  ctx.strokeStyle = C.border; ctx.lineWidth = s;
  ctx.beginPath(); ctx.roundRect(s / 2, s / 2, W - s, H - s, 10 * s); ctx.stroke();

  const codeX = padX + gutterW;
  const lineTop = (i) => padTop + i * lineH;
  const baseline = (i) => lineTop(i) + lineH / 2 + size * 0.36;

  // highlighted (and hovered) lines
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, 10 * s); ctx.clip();
  lines.forEach((_, i) => {
    const n = startLine + i;
    if (highlight.has(n)) {
      ctx.fillStyle = C.band; ctx.fillRect(0, lineTop(i), W, lineH);
      ctx.fillStyle = C.bandBar; ctx.fillRect(0, lineTop(i), 2.5 * s, lineH);
    } else if (hoverLine === n) {
      ctx.fillStyle = C.bandHover; ctx.fillRect(0, lineTop(i), W, lineH);
    }
  });
  ctx.restore();

  // gutter
  if (c.lineNumbers) {
    ctx.font = `400 ${size * 0.86}px ${MONO}`;
    ctx.textAlign = 'right';
    lines.forEach((_, i) => {
      const n = startLine + i;
      ctx.fillStyle = highlight.has(n) ? C.bandNum : C.faint;
      ctx.fillText(String(n), padX + gutterW - 15 * s, baseline(i));
    });
    ctx.strokeStyle = C.border; ctx.lineWidth = s;
    const gx = Math.round(padX + gutterW - 7 * s) + 0.5;
    ctx.beginPath(); ctx.moveTo(gx, padY * 0.6); ctx.lineTo(gx, H - padY * 0.6); ctx.stroke();
  }

  // guides: dotted, from under an opening bracket's line down to its partner,
  // under the first character of the line that opened it, so they land right
  // on the closing brace in tidy code. Python gets one per indent level.
  if (c.guides) {
    const color = (depth) => (c.bracketColors ? C.brackets[depth % C.brackets.length] + '80' : C.faint);
    if (indentGuides) {
      const unit = detectIndentUnit(rawLines);
      const lv = indentLevels(rawLines, unit);
      const maxLv = Math.max(0, ...lv);
      for (let k = 1; k <= maxLv; k++) {
        const x = codeX + (k - 1) * unit * charW + charW * 0.5;
        let run = -1;
        for (let i = 0; i <= lv.length; i++) {
          const inside = i < lv.length && lv[i] >= k;
          if (inside && run < 0) run = i;
          if (!inside && run >= 0) { dotted(ctx, x, lineTop(run) + 2 * s, lineTop(i) - 2 * s, color(k - 1), s); run = -1; }
        }
      }
    } else {
      for (const p of pairs) {
        if (p.close.line - p.open.line < 2) continue;
        const openIndent = rawLines[p.open.line].match(/^ */)[0].length;
        const closeLine = rawLines[p.close.line] || '';
        const closeIndent = closeLine.match(/^ */)[0].length;
        const col = closeIndent === p.close.col ? Math.min(openIndent, closeIndent) : openIndent;
        dotted(ctx, codeX + col * charW + charW * 0.5, lineTop(p.open.line + 1) + 2 * s, lineTop(p.close.line) - 2 * s, color(p.depth), s);
      }
    }
  }

  // code
  ctx.textAlign = 'left';
  lines.forEach((toks, i) => {
    let x = codeX;
    for (const t of toks) {
      ctx.font = tokenFont(t.type, size);
      ctx.fillStyle = t.type === 'bracket'
        ? (c.bracketColors ? C.brackets[t.depth % C.brackets.length] : C.punct)
        : (C[t.type] || C.text);
      ctx.fillText(t.text, x, baseline(i));
      x += ctx.measureText(t.text).width;
    }
  });

  // tag
  if (tag) {
    ctx.fillStyle = C.faint;
    ctx.font = `500 ${tagPx}px ${MONO}`;
    ctx.textAlign = 'right';
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${0.12 * tagPx}px`;
    ctx.fillText(tag, W - 14 * s, 12 * s + tagPx * 0.8);
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }

  cv._layout = { top: padTop, lineH, count: lines.length, startLine };
  return cv;
}

// code size follows the graph's type scale (the axis size, a little bigger),
// so a style profile sets it along with everything else
export function codeFontSize(fontSizes) {
  return ((fontSizes && fontSizes.axis) || 12) + 2;
}

const EXT = {
  c: 'c', cpp: 'cpp', javascript: 'js', typescript: 'ts', python: 'py', java: 'java', csharp: 'cs',
  rust: 'rs', go: 'go', matlab: 'm', json: 'json', bash: 'sh', sql: 'sql', plaintext: 'txt',
};
export function codeExtension(code) { return EXT[codeLang(code)] || 'txt'; }
