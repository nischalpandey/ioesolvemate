const DOUBLE_ESCAPED_CMD_REGEX =
  /\\\\(?=(?:frac|dfrac|tfrac|cfrac|sqrt|left|right|text|textrm|mathrm|mathbf|boldsymbol|bm|mathcal|mathbb|operatorname|overline|bar|hat|vec|tilde|widetilde|widehat|boxed|cancel|binom|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|times|cdot|div|pm|mp|approx|simeq|cong|equiv|leq|le|geq|ge|neq|ne|ll|gg|propto|infty|partial|nabla|sum|prod|int|iint|oint|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|lim|max|min|det|Re|Im|arg|angle|circ|degree|therefore|because|parallel|perp|Rightarrow|implies|rightarrow|to|leftarrow|leftrightarrow|Leftrightarrow|iff|quad|qquad|ldots|cdots|dots|vdots|ddots|;|,|:|!)\b)/g;

const UNIT_RATIO_SET = new Set([
  'm/s',
  'm/sec',
  'km/h',
  'km/hr',
  'rad/s',
  'rad/sec',
  'deg/s',
  'rev/min',
  'rev/s',
  'db/dec',
  'db/decade',
  'db/oct',
  'n/m',
  'n/c',
  'n/mm',
  'kn/m',
  'v/m',
  'a/m',
  'j/kg',
  'w/m',
  'c/m',
  'kg/m',
  'g/cm',
  'bit/s',
  'bits/s',
  'bytes/s',
  'cycles/s',
  'cyc/s',
  'ft/s',
  'in/s',
  'cal/g',
  'kcal/kg',
  'ohm/m',
  'ohms/m',
]);

function stripBalancedOuterParens(s: string): string {
  const t = s.trim();
  if (!t.startsWith('(') || !t.endsWith(')')) return t;
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '(') depth++;
    else if (t[i] === ')') {
      depth--;
      if (depth === 0 && i < t.length - 1) {
        return t;
      }
    }
  }
  return depth === 0 ? t.slice(1, -1).trim() : t;
}

function findLeftOperandStart(src: string, slashIdx: number): number {
  let i = slashIdx - 1;
  while (i >= 0 && src[i] === ' ') i--;
  if (i < 0) return slashIdx;

  // Parenthesized / bracketed / braced / |...| group
  if (src[i] === ')' || src[i] === '}' || src[i] === ']') {
    const closeCh = src[i];
    const openCh = closeCh === ')' ? '(' : closeCh === '}' ? '{' : '[';
    let depth = 0;
    while (i >= 0) {
      if (src[i] === closeCh) depth++;
      else if (src[i] === openCh) {
        depth--;
        if (depth === 0) break;
      }
      i--;
    }
    if (i < 0) return 0;
    // Also grab preceding \left or function/command name (e.g. \sqrt{...}, f(...), \sin(...))
    let j = i - 1;
    while (j >= 0 && /[a-zA-Z0-9_\\^]/.test(src[j])) j--;
    if (j >= 4 && src.slice(j - 4, j + 1) === '\\left') {
      j -= 5;
    }
    return j + 1;
  }

  // Token of letters, digits, underscores, carets, braces, backslashes, dots, bars
  while (i >= 0) {
    const c = src[i];
    if (c === '}') {
      let depth = 1;
      i--;
      while (i >= 0 && depth > 0) {
        if (src[i] === '}') depth++;
        else if (src[i] === '{') depth--;
        i--;
      }
      continue;
    }
    if (/[a-zA-Z0-9_.^\\|]/.test(c)) {
      i--;
    } else {
      break;
    }
  }
  return i + 1;
}

function findRightOperandEnd(src: string, slashIdx: number): number {
  let i = slashIdx + 1;
  while (i < src.length && src[i] === ' ') i++;
  if (i >= src.length) return slashIdx + 1;

  // Handle \left( ... \right)
  if (src.slice(i).startsWith('\\left(') || src.slice(i).startsWith('\\left[')) {
    const openCh = src[i + 5];
    const closeCh = openCh === '(' ? ')' : ']';
    i += 6;
    let depth = 1;
    while (i < src.length && depth > 0) {
      if (src[i] === openCh) depth++;
      else if (src[i] === closeCh) depth--;
      i++;
    }
    // Check trailing exponent ^...
    if (i < src.length && src[i] === '^') {
      i++;
      if (src[i] === '{') {
        let d = 1;
        i++;
        while (i < src.length && d > 0) {
          if (src[i] === '{') d++;
          else if (src[i] === '}') d--;
          i++;
        }
      } else {
        while (i < src.length && /[a-zA-Z0-9]/.test(src[i])) i++;
      }
    }
    return i;
  }

  // Handle \sqrt{...} or \cmd{...}
  if (src[i] === '\\') {
    i++;
    while (i < src.length && /[a-zA-Z]/.test(src[i])) i++;
    if (i < src.length && src[i] === '[') {
      while (i < src.length && src[i] !== ']') i++;
      if (src[i] === ']') i++;
    }
    if (i < src.length && src[i] === '{') {
      let depth = 1;
      i++;
      while (i < src.length && depth > 0) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        i++;
      }
    }
    // Continue if followed by ^ or _ or (...)
    while (i < src.length && /[a-zA-Z0-9_.^\\]/.test(src[i])) {
      if (src[i] === '{') {
        let depth = 1;
        i++;
        while (i < src.length && depth > 0) {
          if (src[i] === '{') depth++;
          else if (src[i] === '}') depth--;
          i++;
        }
      } else {
        i++;
      }
    }
    return i;
  }

  if (src[i] === '(' || src[i] === '{' || src[i] === '[') {
    const openCh = src[i];
    const closeCh = openCh === '(' ? ')' : openCh === '{' ? '}' : ']';
    let depth = 1;
    i++;
    while (i < src.length && depth > 0) {
      if (src[i] === openCh) depth++;
      else if (src[i] === closeCh) depth--;
      i++;
    }
    if (i < src.length && src[i] === '^') {
      i++;
      if (src[i] === '{') {
        let d = 1;
        i++;
        while (i < src.length && d > 0) {
          if (src[i] === '{') d++;
          else if (src[i] === '}') d--;
          i++;
        }
      } else {
        while (i < src.length && /[a-zA-Z0-9]/.test(src[i])) i++;
      }
    }
    return i;
  }

  while (i < src.length) {
    const c = src[i];
    if (c === '{') {
      let depth = 1;
      i++;
      while (i < src.length && depth > 0) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        i++;
      }
      continue;
    }
    if (c === '(') {
      // Function call like s(s+2)
      let depth = 1;
      i++;
      while (i < src.length && depth > 0) {
        if (src[i] === '(') depth++;
        else if (src[i] === ')') depth--;
        i++;
      }
      continue;
    }
    if (/[a-zA-Z0-9_.^\\|]/.test(c)) {
      i++;
    } else {
      break;
    }
  }
  return i;
}

/**
 * Converts inline math fractions like `a/b` or `(Z_L - Z_0)/(Z_L + Z_0)` inside
 * pure LaTeX math expressions into stacked `\frac{...}{...}` while preserving
 * `\text{...}` units and common SI unit ratios (e.g. `rad/s`, `m/s^2`).
 */
export function convertInlineSlashesToFrac(mathExpr: string): string {
  if (!mathExpr || !mathExpr.includes('/')) return mathExpr;

  let cur = mathExpr;
  for (let pass = 0; pass < 12; pass++) {
    let changed = false;
    let i = 0;
    while (i < cur.length) {
      // Skip \text{...}, \mathrm{...}, \operatorname{...}, \url{...}
      const rest = cur.slice(i);
      const skipCmd = rest.match(/^\\(?:text|textrm|mathrm|operatorname|mbox)\s*\{/);
      if (skipCmd) {
        i += skipCmd[0].length;
        let depth = 1;
        while (i < cur.length && depth > 0) {
          if (cur[i] === '{') depth++;
          else if (cur[i] === '}') depth--;
          i++;
        }
        continue;
      }

      if (cur[i] === '/' && (i === 0 || cur[i - 1] !== '\\')) {
        const leftStart = findLeftOperandStart(cur, i);
        const rightEnd = findRightOperandEnd(cur, i);
        const rawNum = cur.slice(leftStart, i).trim();
        const rawDen = cur.slice(i + 1, rightEnd).trim();

        if (rawNum && rawDen) {
          const cleanUnitCheck = `${rawNum}/${rawDen}`
            .toLowerCase()
            .replace(/\^[0-9{}]+/g, '')
            .replace(/\s+/g, '');
          const isUnit = UNIT_RATIO_SET.has(cleanUnitCheck);
          const isDateLike = /^\d{4}$/.test(rawNum) && /^\d{2}$/.test(rawDen);

          if (!isUnit && !isDateLike) {
            const num = stripBalancedOuterParens(rawNum);
            const den = stripBalancedOuterParens(rawDen);
            cur = `${cur.slice(0, leftStart)}\\frac{${num}}{${den}}${cur.slice(rightEnd)}`;
            changed = true;
            break;
          }
        }
      }
      i++;
    }
    if (!changed) break;
  }

  return cur;
}

export function normalizeLatexExpression(rawLatex: string): string {
  let s = (rawLatex || '').trim();
  if (!s) return '';

  // Remove markdown code fences / backticks around formulas
  s = s
    .replace(/^```(?:latex|tex|math)?\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  if (s.startsWith('`') && s.endsWith('`') && s.length > 2) {
    s = s.slice(1, -1).trim();
  }

  // Strip outer math delimiters
  s = s
    .replace(/^\$\$/, '')
    .replace(/\$\$$/, '')
    .replace(/^\$/, '')
    .replace(/\$$/, '')
    .replace(/^\\\(/, '')
    .replace(/\\\)$/, '')
    .replace(/^\\\[/, '')
    .replace(/\\\]$/, '')
    .trim();

  // Fix accidentally double-escaped LaTeX commands (e.g. \\frac -> \frac)
  s = s.replace(DOUBLE_ESCAPED_CMD_REGEX, '\\');

  // Common aliases KaTeX doesn't natively know & force stacked \frac instead of \tfrac
  s = s
    .replace(/=>/g, '\\Rightarrow ')
    .replace(/\\ang\b/g, '\\angle ')
    .replace(/\\degree\b/g, '^{\\circ}')
    .replace(/\\tfrac\b/g, '\\frac');

  // Ensure inline fractions a/b become stacked \frac{a}{b}
  s = convertInlineSlashesToFrac(s);

  return s.trim();
}

const BALANCED_DELIM_REGEX = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$])+\$)/g;

/**
 * Strips unbalanced orphan `$` delimiters so they don't break math tokenization,
 * while preserving every legitimately paired `$...$` or `$$...$$`.
 */
function repairUnbalancedDollars(text: string): string {
  const dollarPositions: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '$' && (i === 0 || text[i - 1] !== '\\')) {
      // Skip $$ as a single marker if adjacent
      if (text[i + 1] === '$') {
        i++;
      } else {
        dollarPositions.push(i);
      }
    }
  }
  if (dollarPositions.length % 2 === 0) return text;

  // Odd number of single '$' -> drop the single '$' that doesn't cleanly enclose a math token.
  // Heuristic: check from left to right if a pair spans across ". " + Capital word (likely broken boundary).
  const chars = text.split('');
  let removed = false;
  for (let k = 0; k < dollarPositions.length - 1; k += 2) {
    const start = dollarPositions[k];
    const end = dollarPositions[k + 1];
    const inner = text.slice(start + 1, end);
    if (/\.\s+[A-Z][a-z]{2,}/.test(inner) || inner.length > 220) {
      // Wait: if 'start' looks like closing of earlier expression (preceded by LaTeX command/symbol), drop 'start'
      const before = text.slice(Math.max(0, start - 35), start);
      if (/\\[a-zA-Z]+|\}|\)|_|\^/.test(before)) {
        chars[start] = '';
      } else {
        chars[end] = '';
      }
      removed = true;
      break;
    }
  }
  if (!removed && dollarPositions.length > 0) {
    const lastIdx = dollarPositions[dollarPositions.length - 1];
    const firstIdx = dollarPositions[0];
    // Usually an orphan '$' is either trailing after \Omega$ or lone '$' at the end
    const beforeLast = text.slice(Math.max(0, lastIdx - 30), lastIdx);
    if (/\\[a-zA-Z]+|\}|\)|\d/.test(beforeLast)) {
      chars[lastIdx] = '';
    } else {
      chars[firstIdx] = '';
    }
  }
  return chars.join('');
}

const HAS_LATEX_CMD_REGEX =
  /(?:\\(?:frac|dfrac|tfrac|cfrac|sqrt|left|right|text|textrm|mathrm|mathbf|boldsymbol|bm|mathcal|overline|bar|hat|vec|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|times|cdot|div|pm|mp|approx|simeq|cong|equiv|leq|le|geq|ge|neq|ne|ll|gg|propto|infty|partial|nabla|sum|prod|int|sin|cos|tan|log|ln|exp|lim|angle|circ|degree|therefore|because|parallel|perp|Rightarrow|implies|rightarrow|to|leftarrow|leftrightarrow|Leftrightarrow|iff|quad|qquad)\b|\\[,;:!])/;

function isLikelyPureMathString(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  // Already contains $...$
  if (/(?<!\\)\$/.test(t)) return false;
  const withoutCmdArgs = t
    .replace(/\\(?:text|textrm|mathrm|operatorname|mbox)\{[^}]*\}/g, ' ')
    .replace(/\\[a-zA-Z]+/g, ' ');
  // Count plain English multi-letter lowercase words (>= 3 letters)
  const englishWords = (withoutCmdArgs.match(/\b[a-z]{3,}\b/g) || []).filter(
    (w) => !['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'log', 'exp', 'lim', 'max', 'min', 'det', 'mod', 'ohm', 'rad', 'and'].includes(w)
  );
  if (englishWords.length === 0) {
    return (
      HAS_LATEX_CMD_REGEX.test(t) ||
      /[a-zA-Z0-9]\s*[_^]\s*(?:\{[^}]+\}|[a-zA-Z0-9+-])/.test(t) ||
      /^[a-zA-Z0-9_()[\]|\\{}^+\-*/=.,\s]+$/.test(t)
    );
  }
  return false;
}

/**
 * Finds and wraps bare LaTeX equations/commands/subscripts inside a plain prose
 * segment (that has no $...$ delimiters) into `$...$` so KaTeX and the
 * handwritten renderer both format them cleanly without ever displaying raw code.
 */
function wrapBareLatexInProseSegment(segment: string): string {
  if (!segment) return segment;

  // Quick check: does segment contain ANY bare LaTeX, subscript/superscript, or inline math fraction?
  const hasMathCandidate =
    HAS_LATEX_CMD_REGEX.test(segment) ||
    /[A-Za-z0-9)][_^](?:\{[^}]+\}|[A-Za-z0-9+-]+)/.test(segment) ||
    /\b[A-Za-z0-9_]+\/[A-Za-z0-9_]+\b/.test(segment);

  if (!hasMathCandidate) return segment;

  // If the entire segment is pure math (e.g., table cell `\frac{Z_L - Z_0}{Z_L + Z_0}`), wrap whole thing
  if (isLikelyPureMathString(segment) && (HAS_LATEX_CMD_REGEX.test(segment) || /[_^]/.test(segment) || /\b[a-zA-Z0-9]+\/[a-zA-Z0-9]+\b/.test(segment))) {
    const unitCheck = segment.trim().toLowerCase();
    if (!UNIT_RATIO_SET.has(unitCheck)) {
      return `$${convertInlineSlashesToFrac(segment.trim())}$`;
    }
  }

  // Split segment into words/chunks while keeping LaTeX balanced braces together
  // Tokenize into:
  //   - English prose words (plain letters length >= 2 with no \, _, ^, =, digits)
  //   - Math tokens / equations (anything with \, _, ^, =, <, >, ±, numbers+math, |...|, etc.)
  const tokens: Array<{ raw: string; isSpace: boolean; isMathy: boolean }> = [];
  let idx = 0;
  while (idx < segment.length) {
    if (/\s/.test(segment[idx])) {
      let end = idx + 1;
      while (end < segment.length && /\s/.test(segment[end])) end++;
      tokens.push({ raw: segment.slice(idx, end), isSpace: true, isMathy: false });
      idx = end;
      continue;
    }

    // Read a non-space token, expanding across balanced {...} and (...) when preceded by \, _, ^, or math char
    let end = idx;
    let braceDepth = 0;
    let parenDepth = 0;
    while (end < segment.length) {
      const ch = segment[end];
      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
      else if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
      else if (/\s/.test(ch) && braceDepth === 0 && parenDepth === 0) break;
      end++;
    }

    let rawTok = segment.slice(idx, end);
    // Strip trailing sentence punctuation from mathy token (like `.`, `,`, `;`, `:`, `?`) unless inside braces
    let trailingPunct = '';
    const punctMatch = rawTok.match(/^(.+?)([.,;:?!]+)$/);
    if (
      punctMatch &&
      !rawTok.endsWith('\\;') &&
      !rawTok.endsWith('\\,') &&
      !rawTok.endsWith('\\:') &&
      !rawTok.endsWith('\\!')
    ) {
      rawTok = punctMatch[1];
      trailingPunct = punctMatch[2];
    }

    const isCmd = HAS_LATEX_CMD_REGEX.test(rawTok) || /\\[a-zA-Z]+/.test(rawTok);
    const isSubSup = /(?:^|[A-Za-z0-9|)])[_^](?:\{[^}]+\}|[A-Za-z0-9+-]+)/.test(rawTok) && !/^[a-z]{4,}_[a-z]{3,}$/.test(rawTok);
    const isFracTok =
      /^(?:\([^)]+\)|[A-Za-z0-9_\\{}]+)\/(?:\([^)]+\)|[A-Za-z0-9_\\{}]+)$/.test(rawTok) &&
      !UNIT_RATIO_SET.has(rawTok.toLowerCase()) &&
      !/^\d{4}\/\d{2}/.test(rawTok) &&
      !/^(?:http|https|and|or|true|false|yes|no|on|off|in|out|min|max)$/i.test(rawTok.split('/')[0]);
    const isOp = /^[=<>≈≃≤≥≠±×÷+−⇒→←↔]+$/.test(rawTok);
    const isAbsOrSym = /^\|[^|\s]+\|$/.test(rawTok);

    const isMathy = isCmd || isSubSup || isFracTok || isOp || isAbsOrSym;
    tokens.push({ raw: rawTok, isSpace: false, isMathy });
    if (trailingPunct) {
      tokens.push({ raw: trailingPunct, isSpace: false, isMathy: false });
    }
    idx = end;
  }

  // Expand mathy runs to absorb adjacent numbers/single-letter variables connected by math operators (=, +, -, ×)
  const isWeakMathNeighbor = (tok: string): boolean => {
    return (
      /^[+-]?\d+(?:\.\d+)?$/.test(tok) ||
      /^[+-]?\d*(?:\.\d+)?[a-zA-Z]$/.test(tok) ||
      /^[a-zA-Z]\([a-zA-Z0-9,\s+-]+\)$/.test(tok) ||
      /^j\d+(?:\.\d+)?$/.test(tok) ||
      /^\([^)]+\)$/.test(tok)
    );
  };

  for (let pass = 0; pass < 3; pass++) {
    for (let t = 0; t < tokens.length; t++) {
      if (!tokens[t].isMathy) continue;
      // Look left across a single space
      if (t >= 2 && tokens[t - 1].isSpace && !tokens[t - 2].isMathy && isWeakMathNeighbor(tokens[t - 2].raw)) {
        // Only pull single-letter or numeric neighbor in if it precedes an operator or command (e.g. `50 \Omega` or `1 + j`)
        if (
          /^[=<>≈≤≥≠±×÷+\-\\]/.test(tokens[t].raw) ||
          HAS_LATEX_CMD_REGEX.test(tokens[t].raw) ||
          (t >= 4 && tokens[t - 2].raw === '=')
        ) {
          tokens[t - 2].isMathy = true;
        }
      }
      // Look right across a single space
      if (
        t + 2 < tokens.length &&
        tokens[t + 1].isSpace &&
        !tokens[t + 2].isMathy &&
        isWeakMathNeighbor(tokens[t + 2].raw)
      ) {
        if (
          /[=<>≈≤≥≠±×÷+\-]$/.test(tokens[t].raw) ||
          tokens[t + 2].raw.startsWith('j') ||
          /^[=<>≈≤≥≠±×÷+\-]/.test(tokens[t + 2].raw)
        ) {
          tokens[t + 2].isMathy = true;
        }
      }
    }
  }

  // Merge adjacent mathy tokens separated only by single spaces into `$ ... $`
  let out = '';
  let t = 0;
  while (t < tokens.length) {
    if (!tokens[t].isMathy) {
      out += tokens[t].raw;
      t++;
      continue;
    }

    // Start math run, trim pure standalone '=' or '+' if there is nothing mathy with it
    let runEnd = t;
    while (
      runEnd + 2 < tokens.length &&
      tokens[runEnd + 1].isSpace &&
      tokens[runEnd + 2].isMathy
    ) {
      runEnd += 2;
    }

    const combined = tokens
      .slice(t, runEnd + 1)
      .map((x) => x.raw)
      .join('');

    // Don't wrap a lone punctuation operator like `+` or `=`
    if (/^[=+\-*/<>]$/.test(combined.trim())) {
      out += combined;
    } else {
      out += `$${convertInlineSlashesToFrac(combined)}$`;
    }
    t = runEnd + 1;
  }

  return out;
}

/**
 * Normalizes any mixed prose + LaTeX string:
 * - Unescapes double-escaped LaTeX commands (`\\frac` -> `\frac`)
 * - Repairs unbalanced orphan `$` markers
 * - Ensures every math expression/equation/fraction is enclosed in `$...$`
 * - Converts inline `a/b` inside math spans to stacked `\frac{a}{b}`
 */
export function normalizeMixedMathText(rawText: string): string {
  if (!rawText) return '';
  let s = String(rawText)
    .replace(DOUBLE_ESCAPED_CMD_REGEX, '\\')
    .replace(/=>/g, '⇒');

  s = repairUnbalancedDollars(s);

  const out: string[] = [];
  let lastIdx = 0;
  BALANCED_DELIM_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = BALANCED_DELIM_REGEX.exec(s)) !== null) {
    if (m.index > lastIdx) {
      out.push(wrapBareLatexInProseSegment(s.slice(lastIdx, m.index)));
    }
    const tok = m[0];
    if (tok.startsWith('$$') || tok.startsWith('\\[')) {
      const inner = normalizeLatexExpression(tok);
      out.push(`$$${inner}$$`);
    } else {
      const inner = normalizeLatexExpression(tok);
      out.push(`$${inner}$`);
    }
    lastIdx = m.index + tok.length;
  }
  if (lastIdx < s.length) {
    out.push(wrapBareLatexInProseSegment(s.slice(lastIdx)));
  }

  return out.join('');
}

const UNICODE_SUBSCRIPTS: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  a: 'ₐ',
  e: 'ₑ',
  h: 'ₕ',
  i: 'ᵢ',
  j: 'ⱼ',
  k: 'ₖ',
  l: 'ₗ',
  m: 'ₘ',
  n: 'ₙ',
  o: 'ₒ',
  p: 'ₚ',
  r: 'ᵣ',
  s: 'ₛ',
  t: 'ₜ',
  u: 'ᵤ',
  v: 'ᵥ',
  x: 'ₓ',
};

const UNICODE_SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  n: 'ⁿ',
  i: 'ⁱ',
};

const READABLE_SYMBOLS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  vartheta: 'θ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  upsilon: 'υ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Xi: 'Ξ',
  Pi: 'Π',
  Sigma: 'Σ',
  Upsilon: 'Υ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  mp: '∓',
  approx: '≈',
  equiv: '≡',
  leq: '≤',
  le: '≤',
  geq: '≥',
  ge: '≥',
  neq: '≠',
  ne: '≠',
  infty: '∞',
  partial: '∂',
  nabla: '∇',
  sum: 'Σ',
  prod: 'Π',
  int: '∫',
  angle: '∠',
  circ: '°',
  degree: '°',
  therefore: '∴',
  because: '∵',
  parallel: '∥',
  perp: '⊥',
  Rightarrow: '⇒',
  implies: '⇒',
  rightarrow: '→',
  to: '→',
  leftarrow: '←',
  leftrightarrow: '↔',
  Leftrightarrow: '⇔',
  prime: '′',
};

/**
 * Converts LaTeX / `$...$` notation into clean readable Unicode text for compact
 * SVG/Canvas diagram labels where KaTeX HTML cannot be mounted directly.
 */
export function latexToReadableUnicode(rawText: string): string {
  if (!rawText) return '';
  let s = String(rawText)
    .replace(DOUBLE_ESCAPED_CMD_REGEX, '\\')
    .replace(/\$\$/g, '')
    .replace(/(?<!\\)\$/g, '')
    .replace(/\\\(|\\\)|\\\[|\\\]/g, '')
    .replace(/\\left\s*([()[\]|.]|\\{|\\})/g, (_m, d) => (d === '.' ? '' : d.replace('\\', '')))
    .replace(/\\right\s*([()[\]|.]|\\{|\\})/g, (_m, d) => (d === '.' ? '' : d.replace('\\', '')))
    .replace(/\\(?:text|textrm|mathrm|mathbf|boldsymbol|bm|operatorname|mbox)\{([^}]*)\}/g, '$1')
    .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1)/($2)')
    .replace(/\\sqrt\s*\{([^{}]+)\}/g, '√($1)')
    .replace(/\\[,;:!]/g, ' ');

  s = s.replace(/\\([a-zA-Z]+)/g, (_m, cmd: string) => READABLE_SYMBOLS[cmd] ?? cmd);

  // Convert simple subscripts _{x} or _x when all characters have Unicode subscript glyphs
  s = s.replace(/_(?:\{([^{}]+)\}|([a-zA-Z0-9+-]))/g, (full, braced, single) => {
    const val = (braced || single || '') as string;
    if ([...val].every((ch) => UNICODE_SUBSCRIPTS[ch] !== undefined)) {
      return [...val].map((ch) => UNICODE_SUBSCRIPTS[ch]).join('');
    }
    return braced ? `_${braced}` : full;
  });

  // Convert simple superscripts ^{x} or ^x when all characters have Unicode superscript glyphs
  s = s.replace(/\^(?:\{([^{}]+)\}|([a-zA-Z0-9+-]))/g, (full, braced, single) => {
    const val = (braced || single || '') as string;
    if ([...val].every((ch) => UNICODE_SUPERSCRIPTS[ch] !== undefined)) {
      return [...val].map((ch) => UNICODE_SUPERSCRIPTS[ch]).join('');
    }
    return braced ? `^${braced}` : full;
  });

  return s.replace(/\s+/g, ' ').trim();
}
