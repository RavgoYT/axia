// ── Code highlighting for the code snapshot tool ─────────────────────────────
// A small hand-rolled tokenizer instead of a highlighting library: it only has
// to color a pasted snippet for an image, so a table of keywords per language
// plus one generic scanner covers it, and the colors stay Axia's.
//
// tokenize(code, lang) → { lines: [[{ type, text, depth? }]], pairs, indents }
//   type: plain | comment | string | number | keyword | type | constant |
//         function | preproc | decorator | punct | bracket
//   pairs: multi-line bracket pairs { open: {line, col}, close: {line, col}, depth }
//          (what the dotted guides are drawn from)
// detectLanguage(code) → language id, from a few telltale patterns.

const words = (s) => new Set(s.split(/\s+/).filter(Boolean));

const C_KW = 'auto break case const continue default do else enum extern for goto if inline register restrict return sizeof static struct switch typedef union volatile while _Static_assert _Alignas _Alignof _Noreturn';
const C_TYPES = 'void char short int long float double signed unsigned bool _Bool size_t ssize_t ptrdiff_t intptr_t uintptr_t int8_t int16_t int32_t int64_t uint8_t uint16_t uint32_t uint64_t FILE';
const CPP_KW = `${C_KW} class namespace template typename public private protected virtual override final new delete this operator using try catch throw noexcept constexpr consteval constinit decltype explicit friend mutable static_cast dynamic_cast reinterpret_cast const_cast co_await co_return co_yield concept requires`;
const JS_KW = 'break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async await get set as';
const TS_KW = `${JS_KW} type interface enum implements declare namespace module readonly abstract private protected public keyof infer is satisfies`;
const TS_TYPES = 'string number boolean any unknown never object symbol bigint void undefined Record Partial Promise Array Map Set';

export const LANGUAGES = {
  c: {
    label: 'C', line: ['//'], block: [['/*', '*/']], strings: ['"', "'"], preproc: true,
    keywords: words(C_KW), types: words(C_TYPES), constants: words('NULL true false EOF'),
    typeSuffix: /_t$/, brackets: true,
  },
  cpp: {
    label: 'C++', line: ['//'], block: [['/*', '*/']], strings: ['"', "'"], preproc: true,
    keywords: words(CPP_KW), types: words(`${C_TYPES} string vector map unordered_map array unique_ptr shared_ptr optional std auto`),
    constants: words('nullptr NULL true false'), typeSuffix: /_t$/, capitalTypes: true, brackets: true,
  },
  javascript: {
    label: 'JavaScript', line: ['//'], block: [['/*', '*/']], strings: ['"', "'", '`'],
    keywords: words(JS_KW), types: words('Array Object String Number Boolean Map Set Promise Math JSON Date Error RegExp Symbol'),
    constants: words('true false null undefined NaN Infinity'), capitalTypes: true, brackets: true,
  },
  typescript: {
    label: 'TypeScript', line: ['//'], block: [['/*', '*/']], strings: ['"', "'", '`'],
    keywords: words(TS_KW), types: words(TS_TYPES), decorators: true,
    constants: words('true false null undefined NaN Infinity'), capitalTypes: true, brackets: true,
  },
  python: {
    label: 'Python', line: ['#'], block: [], strings: ['"""', "'''", '"', "'"], decorators: true,
    keywords: words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'),
    types: words('int float str bool list dict set tuple bytes object type complex frozenset'),
    constants: words('True False None self cls'), builtins: words('print len range enumerate zip map filter open sum min max abs sorted isinstance super'),
    capitalTypes: true, brackets: true, indentGuides: true,
  },
  java: {
    label: 'Java', line: ['//'], block: [['/*', '*/']], strings: ['"', "'"], decorators: true,
    keywords: words('abstract assert break case catch class continue default do else enum extends final finally for if implements import instanceof interface native new package private protected public return static super switch synchronized this throw throws transient try volatile while var record yield'),
    types: words('void boolean byte char short int long float double String Object Integer List Map'),
    constants: words('true false null'), capitalTypes: true, brackets: true,
  },
  csharp: {
    label: 'C#', line: ['//'], block: [['/*', '*/']], strings: ['"', "'"],
    keywords: words('abstract as base break case catch class const continue default delegate do else enum event explicit extern finally fixed for foreach get set if implicit in interface internal is lock namespace new operator out override params private protected public readonly ref return sealed sizeof static struct switch this throw try typeof unchecked unsafe using var virtual volatile while async await record init'),
    types: words('void bool byte char decimal double float int long object sbyte short string uint ulong ushort'),
    constants: words('true false null'), capitalTypes: true, brackets: true,
  },
  rust: {
    label: 'Rust', line: ['//'], block: [['/*', '*/']], strings: ['"'],
    keywords: words('as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while'),
    types: words('i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box'),
    constants: words('true false None Some Ok Err'), capitalTypes: true, brackets: true, macros: true,
  },
  go: {
    label: 'Go', line: ['//'], block: [['/*', '*/']], strings: ['"', '`', "'"],
    keywords: words('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var'),
    types: words('bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any'),
    constants: words('true false nil iota'), brackets: true,
  },
  matlab: {
    label: 'MATLAB', line: ['%'], block: [['%{', '%}']], strings: ["'", '"'],
    keywords: words('break case catch classdef continue else elseif end for function global if otherwise parfor persistent return switch try while'),
    types: words(''), constants: words('true false pi inf Inf NaN nan eps'),
    builtins: words('zeros ones linspace plot figure hold xlabel ylabel title legend size length disp fprintf sprintf sum mean std max min abs sqrt exp log'),
    brackets: true,
  },
  json: {
    label: 'JSON', line: [], block: [], strings: ['"'], keywords: words(''), types: words(''),
    constants: words('true false null'), brackets: true, jsonKeys: true,
  },
  bash: {
    label: 'Shell', line: ['#'], block: [], strings: ['"', "'"],
    keywords: words('if then else elif fi for in do done while until case esac function return local export readonly declare set unset shift exit'),
    types: words(''), constants: words('true false'),
    builtins: words('echo cd ls cat grep sed awk printf read source mkdir rm cp mv chmod git npm python pip curl'),
    brackets: true, variables: true,
  },
  sql: {
    label: 'SQL', line: ['--'], block: [['/*', '*/']], strings: ["'", '"'], caseless: true,
    keywords: words('select from where and or not insert into values update set delete create table drop alter add join left right inner outer full on as group by order having limit offset distinct union all case when then else end is null in like between exists primary key foreign references index view with returning asc desc'),
    types: words('int integer bigint smallint text varchar char boolean bool date timestamp numeric decimal real float double serial'),
    constants: words('true false null'), brackets: true,
  },
  plaintext: { label: 'Plain text', line: [], block: [], strings: [], keywords: words(''), types: words(''), constants: words('') },
};

export const LANGUAGE_IDS = Object.keys(LANGUAGES);

// ── Language detection ──
// Each language gets points for patterns that are hard to mistake for
// anything else; the highest score wins. Ties and zero scores fall back to
// plain text rather than guessing.
const SIGNS = {
  c: [/^\s*(static\s+)?(inline\s+)?(const\s+)?(void|int|double|float|char|long|short|unsigned|bool|size_t|u?int\d+_t)\s+\**\w+\s*\([^)]*\)\s*\{?\s*$/m,
    /\((double|int|float|char|long|unsigned|size_t|u?int\d+_t)\s*\**\)\s*[\w(]/, /\bNULL\b/,
    /#include\s*<\w+\.h>/, /\b(u?int\d+_t|size_t)\b/, /\btypedef\s+struct\b/, /\bprintf\s*\(/, /->\w/, /\bmalloc\s*\(/, /\bvoid\s+\w+\s*\(/, /\b(static|const)\s+(int|double|char|float)\b/, /#define\s+\w+/],
  cpp: [/#include\s*<(iostream|vector|string|memory|map|algorithm)>/, /\bstd::/, /\btemplate\s*</, /\bnamespace\s+\w+/, /\bcout\s*<</, /\bnullptr\b/, /\bclass\s+\w+\s*(:\s*public)?/, /::\w+\s*\(/],
  python: [/^\s*def\s+\w+\s*\(.*\)\s*(->\s*[\w[\], ]+)?:\s*$/m, /^\s*(import\s+\w+|from\s+[\w.]+\s+import\s+)/m, /\bself\b/, /\belif\b/, /:\s*$/m, /\bNone\b/, /^\s*@\w+/m, /\bprint\(/],
  javascript: [/\b(const|let)\s+\w+\s*=/, /=>/, /\bfunction\s*\w*\s*\(/, /\bconsole\.\w+/, /\bimport\s+.*\s+from\s+['"]/, /\bexport\s+(default|const|function)/, /\bdocument\.|\bwindow\./, /===|!==/],
  typescript: [/:\s*(string|number|boolean|any|unknown|void)\b/, /\binterface\s+\w+\s*\{/, /\btype\s+\w+\s*=/, /<\w+>\(/, /\bas\s+const\b/, /\bimplements\s+\w+/],
  java: [/\bpublic\s+(static\s+)?(class|void|final)\b/, /\bSystem\.out\./, /\bimport\s+java\./, /\bprivate\s+final\b/, /@Override/, /\bString\[\]\s+args/],
  csharp: [/\busing\s+System/, /\bConsole\.Write/, /\bnamespace\s+\w+(\.\w+)*\s*$/m, /\bpublic\s+(async\s+)?Task\b/, /\{\s*get;\s*set;\s*\}/, /\bvar\s+\w+\s*=\s*new\b/],
  rust: [/\bfn\s+\w+\s*(<.*>)?\(/, /\blet\s+mut\b/, /\bimpl\b/, /\bprintln!\s*\(/, /&mut\s/, /\bpub\s+fn\b/, /->\s*(Self|Result|Option|Vec)/, /\buse\s+std::/],
  go: [/\bfunc\s+(\(\w+\s+\*?\w+\)\s*)?\w+\s*\(/, /^\s*package\s+\w+/m, /:=/, /\bfmt\.\w+/, /\bimport\s+\(/, /\bchan\b/, /\bgo\s+func\b/],
  matlab: [/^\s*%[^{}]/m, /^\s*end\s*$/m, /\bfunction\s+\[?.*\]?\s*=\s*\w+\(/, /\b(zeros|ones|linspace)\s*\(/, /\.\*|\.\^|\.\//, /\bfprintf\s*\(\s*'/, /\bdisp\s*\(/, /\belseif\b/],
  bash: [/^#!.*\b(ba|z)?sh\b/, /^\s*(echo|export|cd|sudo|apt|npm|git)\s/m, /\$\{?\w+\}?/, /\bfi\s*$/m, /\$\(/, /\bdone\s*$/m, /^\s*if\s+\[/m],
  sql: [/\bSELECT\b[\s\S]*\bFROM\b/i, /\bINSERT\s+INTO\b/i, /\bCREATE\s+TABLE\b/i, /\bWHERE\b/i, /\bJOIN\b.*\bON\b/i, /\bGROUP\s+BY\b/i],
};

const CPP_ONLY = [/#include\s*<(iostream|vector|string|memory|map|algorithm)>/, /\bstd::/, /\btemplate\s*</, /\bcout\s*<</, /\bnullptr\b/, /\bnamespace\s+\w+/];

export function detectLanguage(code) {
  const text = (code || '').slice(0, 20000);
  if (!text.trim()) return 'plaintext';
  const t = text.trim();
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
    try { JSON.parse(t); return 'json'; } catch { /* not JSON, keep scoring */ }
  }
  let best = 'plaintext', bestScore = 0;
  for (const [lang, signs] of Object.entries(SIGNS)) {
    const score = signs.reduce((s, re) => s + (re.test(text) ? 1 : 0), 0);
    // C-style syntax (casts, "void f(") shows up in lots of languages, so on a
    // tie the more specific language wins over plain C
    if (score > bestScore || (score === bestScore && score > 0 && best === 'c')) { best = lang; bestScore = score; }
  }
  // C++ is a superset of C: only call it C++ when C++-only things showed up.
  if (best === 'c' && CPP_ONLY.some(re => re.test(text))) best = 'cpp';
  // TypeScript is JavaScript plus types: prefer it when type syntax showed up.
  if (best === 'javascript' && SIGNS.typescript.filter(re => re.test(text)).length >= 1) best = 'typescript';
  return bestScore >= 1 ? best : 'plaintext';
}

// ── Tokenizer ──
const OPEN = '([{', CLOSE = ')]}';
const NUM = /^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)[a-zA-Z]*/;
const IDENT = /^[A-Za-z_$][\w$]*/;

function startsWithAny(src, i, list) {
  for (const s of list) if (src.startsWith(s, i)) return s;
  return null;
}

function readString(src, i, quote) {
  let j = i + quote.length;
  while (j < src.length) {
    if (quote.length === 1 && src[j] === '\\') { j += 2; continue; }
    if (src.startsWith(quote, j)) return j + quote.length;
    // single-line strings stop at the end of the line (unterminated)
    if (quote.length === 1 && quote !== '`' && src[j] === '\n') return j;
    j++;
  }
  return src.length;
}

export function tokenize(code, langId) {
  const L = LANGUAGES[langId] || LANGUAGES.plaintext;
  const src = code;
  const flat = [];
  const push = (type, text, extra) => { if (text) flat.push({ type, text, ...extra }); };
  let i = 0;
  let lineStart = true;      // only whitespace so far on this line
  let afterInclude = false;  // C: #include <...> reads as a string
  const stack = [];          // open brackets: { ch, line, col, depth }
  const pairs = [];
  let line = 0, col = 0;
  const advance = (text) => {
    for (const ch of text) {
      if (ch === '\n') { line++; col = 0; } else col++;
    }
  };
  const emit = (type, text, extra) => { push(type, text, extra); advance(text); };

  while (i < src.length) {
    const ch = src[i];
    if (ch === '\n') { emit('plain', '\n'); i++; lineStart = true; afterInclude = false; continue; }
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      let j = i; while (j < src.length && (src[j] === ' ' || src[j] === '\t' || src[j] === '\r')) j++;
      emit('plain', src.slice(i, j)); i = j; continue;
    }
    const wasLineStart = lineStart;
    lineStart = false;

    // comments
    const blk = L.block.find(([o]) => src.startsWith(o, i));
    if (blk) {
      const end = src.indexOf(blk[1], i + blk[0].length);
      const j = end < 0 ? src.length : end + blk[1].length;
      emit('comment', src.slice(i, j)); i = j; continue;
    }
    if (startsWithAny(src, i, L.line) && !(L.variables && src[i - 1] === '$')) {
      let j = src.indexOf('\n', i); if (j < 0) j = src.length;
      emit('comment', src.slice(i, j)); i = j; continue;
    }
    // C preprocessor: the directive word, then the rest reads normally
    if (L.preproc && wasLineStart && ch === '#') {
      const m = /^#\s*\w+/.exec(src.slice(i));
      const word = m ? m[0] : '#';
      afterInclude = /include|import/.test(word);
      emit('preproc', word); i += word.length; continue;
    }
    if (afterInclude && ch === '<') {
      const j = src.indexOf('>', i);
      if (j > 0 && !src.slice(i, j).includes('\n')) { emit('string', src.slice(i, j + 1)); i = j + 1; continue; }
    }
    // strings
    const q = startsWithAny(src, i, L.strings);
    if (q && !(q === "'" && L.label === 'Rust' && /^'[a-z_]\w*[^']/.test(src.slice(i, i + 4)))) {
      const j = readString(src, i, q);
      let type = 'string';
      // JSON: a string followed by ':' is a key
      if (L.jsonKeys && /^\s*:/.test(src.slice(j, j + 40))) type = 'type';
      emit(type, src.slice(i, j)); i = j; continue;
    }
    // decorators / annotations
    if (L.decorators && ch === '@') {
      const m = /^@[\w.]+/.exec(src.slice(i));
      if (m) { emit('decorator', m[0]); i += m[0].length; continue; }
    }
    // shell variables
    if (L.variables && ch === '$') {
      const m = /^\$(\{[^}\n]*\}|\w+|[@#?$!*0-9])/.exec(src.slice(i));
      if (m) { emit('constant', m[0]); i += m[0].length; continue; }
    }
    // numbers (not the tail of an identifier)
    if (/[0-9.]/.test(ch) && !/[\w$]/.test(src[i - 1] || '')) {
      const m = NUM.exec(src.slice(i, i + 64));
      if (m && m[0] !== '.') { emit('number', m[0]); i += m[0].length; continue; }
    }
    // identifiers
    const id = IDENT.exec(src.slice(i, i + 256));
    if (id) {
      const w = id[0];
      const key = L.caseless ? w.toLowerCase() : w;
      const rest = src.slice(i + w.length, i + w.length + 64);
      let type = 'plain';
      if (L.keywords.has(key)) type = 'keyword';
      else if (L.constants.has(key)) type = 'constant';
      else if (L.types.has(key) || (L.typeSuffix && L.typeSuffix.test(w))) type = 'type';
      else if (L.macros && /^!\s*[([{]/.test(rest)) type = 'function';
      else if (/^\s*\(/.test(rest)) type = 'function';
      else if (L.builtins?.has(key)) type = 'function';
      else if (/^[A-Z][A-Z0-9_]{2,}$/.test(w)) type = 'constant';       // MACROS and CONSTANTS
      else if (L.capitalTypes && /^[A-Z][a-z0-9]\w*$/.test(w)) type = 'type';
      emit(type, w); i += w.length; continue;
    }
    // brackets, with depth for coloring and pairs for guides
    if (L.brackets && OPEN.includes(ch)) {
      const depth = stack.length;
      stack.push({ ch, line, col, depth });
      emit('bracket', ch, { depth }); i++; continue;
    }
    if (L.brackets && CLOSE.includes(ch)) {
      const want = OPEN[CLOSE.indexOf(ch)];
      let depth = Math.max(0, stack.length - 1);
      // pop to the matching opener (tolerates broken snippets)
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].ch === want) {
          const o = stack[k];
          stack.length = k;
          depth = o.depth;
          if (line > o.line) pairs.push({ open: { line: o.line, col: o.col }, close: { line, col }, depth, ch: want });
          break;
        }
      }
      emit('bracket', ch, { depth }); i++; continue;
    }
    // anything else: operators and punctuation, one char at a time
    emit('punct', ch); i++;
  }

  // split the flat token list into lines (comments and strings can span lines)
  const lines = [[]];
  for (const tok of flat) {
    const parts = tok.text.split('\n');
    parts.forEach((p, k) => {
      if (k > 0) lines.push([]);
      if (p) lines[lines.length - 1].push({ ...tok, text: p });
    });
  }
  return { lines, pairs, indentGuides: !!L.indentGuides };
}

// ── Source clean-up before drawing ──
// Tabs to spaces, trailing whitespace off, blank lines trimmed at both ends,
// and (optionally) the common indent removed so a snippet copied from deep
// inside a function doesn't hug the right edge.
export function prepareCode(code, { tabWidth = 4, dedent = true } = {}) {
  let lines = (code || '').replace(/\r\n?/g, '\n').split('\n').map(l => {
    let out = '';
    for (const ch of l) out += ch === '\t' ? ' '.repeat(tabWidth - (out.length % tabWidth)) : ch;
    return out.replace(/\s+$/, '');
  });
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (dedent) {
    const ind = lines.filter(l => l.trim()).map(l => l.match(/^ */)[0].length);
    const cut = ind.length ? Math.min(...ind) : 0;
    if (cut) lines = lines.map(l => l.slice(cut));
  }
  return lines.join('\n');
}

// Indentation-based guides (for languages without braces, i.e. Python):
// for each line, the indent levels it sits inside. Blank lines take the
// smaller indent of their neighbours so the guides don't break on them.
export function indentLevels(lines, unit) {
  const ind = lines.map(l => (l.trim() ? l.match(/^ */)[0].length : -1));
  for (let i = 0; i < ind.length; i++) {
    if (ind[i] >= 0) continue;
    let a = -1, b = -1;
    for (let k = i - 1; k >= 0; k--) if (ind[k] >= 0) { a = ind[k]; break; }
    for (let k = i + 1; k < ind.length; k++) if (ind[k] >= 0) { b = ind[k]; break; }
    ind[i] = Math.max(0, Math.min(a < 0 ? 0 : a, b < 0 ? 0 : b));
  }
  return ind.map(n => Math.floor(n / unit));
}

export function detectIndentUnit(lines) {
  const ind = lines.map(l => l.match(/^ */)[0].length).filter(n => n > 0);
  if (!ind.length) return 4;
  return ind.every(n => n % 4 === 0) ? 4 : ind.every(n => n % 2 === 0) ? 2 : Math.min(...ind);
}

// "3-5, 9" → Set {3, 4, 5, 9}
export function parseLineSet(text) {
  const out = new Set();
  for (const part of (text || '').split(/[,\s]+/)) {
    const m = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part.trim());
    if (!m) continue;
    const a = +m[1], b = m[2] ? +m[2] : a;
    for (let k = Math.min(a, b); k <= Math.max(a, b) && out.size < 5000; k++) out.add(k);
  }
  return out;
}
