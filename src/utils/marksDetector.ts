export interface DetectedMarksResult {
  total: number;
  matches: Array<{ raw: string; total: number; parts: number[] }>;
  summaryText: string;
}

/**
 * Detects IOE Nepal B.E. marks notation inside question text, such as:
 *   [4], (4), [8], (10), [4+4], (2+6), [3+3+4], [8 marks], (6 Marks), 10 marks, 4M
 * Carefully ignores common non-mark numbers like years (2079), voltages, or equation refs.
 */
export function detectIOEMarks(text: string): DetectedMarksResult | null {
  if (!text || !text.trim()) return null;

  const found: Array<{ raw: string; total: number; parts: number[]; index: number }> = [];

  // 1. Bracketed or parenthesized compound sums like [4+4], (2+6), [3+3+4], [4+6 marks]
  const compoundRegex = /[\[(]\s*(\d{1,2}(?:\s*\+\s*\d{1,2})+)\s*(?:marks?|mks?|m)?\s*[\])]/gi;
  for (const m of text.matchAll(compoundRegex)) {
    const raw = m[0];
    const parts = m[1]
      .split('+')
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !Number.isNaN(n) && n >= 1 && n <= 16);
    if (parts.length >= 2) {
      const total = parts.reduce((a, b) => a + b, 0);
      if (total >= 2 && total <= 25) {
        found.push({ raw, total, parts, index: m.index ?? 0 });
      }
    }
  }

  // 2. Bracketed or parenthesized single mark like [4], (8), [10 marks], (4M)
  const singleBracketRegex = /[\[(]\s*(\d{1,2})\s*(marks?|mks?|m)?\s*[\])]/gi;
  for (const m of text.matchAll(singleBracketRegex)) {
    const idx = m.index ?? 0;
    // Skip if already matched inside a compound match range
    if (found.some((f) => idx >= f.index && idx < f.index + f.raw.length)) continue;

    const value = parseInt(m[1], 10);
    const hasUnit = Boolean(m[2]);
    if (Number.isNaN(value) || value < 1 || value > 20) continue;

    // Avoid false positives like "Fig. (1)" or "Eq. (2)" or "(1) Given"
    const before = text.slice(Math.max(0, idx - 10), idx).toLowerCase();
    const after = text.slice(idx + m[0].length, idx + m[0].length + 6);
    if (!hasUnit && /(eq\.?|fig\.?|step|table|eqn\.?|part|case)\s*$/i.test(before)) continue;
    // Avoid list markers at line start like "(1) Something" unless it has explicit "marks" unit
    if (!hasUnit && /(?:^|\n)\s*$/.test(text.slice(Math.max(0, idx - 4), idx))) continue;
    // Prefer tags near punctuation/end of clause/line or with explicit marks label
    const looksLikeMarkTag =
      hasUnit ||
      m[0].startsWith('[') ||
      /[.?!;:]\s*$/.test(before) ||
      /^\s*(?:$|\n|[.,;])/.test(after);

    if (looksLikeMarkTag) {
      found.push({ raw: m[0], total: value, parts: [value], index: idx });
    }
  }

  // 3. Explicit trailing text like "8 marks", "4 Marks", "10 mks"
  const explicitWordRegex = /\b(\d{1,2})\s*(?:marks?|mks?)\b/gi;
  for (const m of text.matchAll(explicitWordRegex)) {
    const idx = m.index ?? 0;
    if (found.some((f) => idx >= f.index && idx < f.index + f.raw.length)) continue;
    const value = parseInt(m[1], 10);
    if (value >= 1 && value <= 20) {
      found.push({ raw: m[0], total: value, parts: [value], index: idx });
    }
  }

  if (found.length === 0) return null;

  found.sort((a, b) => a.index - b.index);
  const matches = found.map(({ raw, total, parts }) => ({ raw, total, parts }));
  const total = matches.reduce((sum, item) => sum + item.total, 0);

  const summaryText =
    matches.length === 1
      ? `${matches[0].total} ${matches[0].total === 1 ? 'Mark' : 'Marks'} detected from ${matches[0].raw}`
      : `${matches.length} marks tags detected (${matches.map((x) => x.raw).join(', ')}) · Total ${total}M`;

  return { total, matches, summaryText };
}
