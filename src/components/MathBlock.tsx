import katex from 'katex';
import { Fragment, useMemo } from 'react';
import {
  latexToReadableUnicode,
  normalizeLatexExpression,
  normalizeMixedMathText,
} from '../utils/mathText';

interface MathBlockProps {
  latex: string;
  displayMode?: boolean;
  className?: string;
}

const MATH_TOKEN_REGEX = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:\\.|[^$])+\$)/g;

function hasMultipleMixedSegments(raw: string): boolean {
  const s = (raw || '').trim();
  if (!s) return false;
  MATH_TOKEN_REGEX.lastIndex = 0;
  const first = MATH_TOKEN_REGEX.exec(s);
  if (!first) return false;
  return first[0].length < s.length;
}

function renderKatexHtml(rawLatex: string, displayMode: boolean): string {
  const cleaned = normalizeLatexExpression(rawLatex);
  if (!cleaned) return '';

  // Ensure inline fractions/integrals/sums/roots still use stacked display sizing when needed
  const expression =
    !displayMode && /\\(?:frac|dfrac|sum|int|prod|lim)/.test(cleaned)
      ? `\\displaystyle ${cleaned}`
      : cleaned;

  try {
    return katex.renderToString(expression, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return latexToReadableUnicode(cleaned);
  }
}

export function MathBlock({ latex, displayMode = true, className = '' }: MathBlockProps) {
  const isMixed = useMemo(() => hasMultipleMixedSegments(latex), [latex]);
  const html = useMemo(() => (isMixed ? '' : renderKatexHtml(latex, displayMode)), [latex, displayMode, isMixed]);

  if (isMixed) {
    return <RichMathText text={latex} className={`block leading-relaxed ${className}`} />;
  }

  return (
    <span
      className={`max-w-full ${
        displayMode
          ? 'overflow-x-auto block py-1.5'
          : 'inline-block align-middle py-0.5 leading-normal'
      } ${className}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

interface RichMathTextProps {
  text: string;
  className?: string;
}

export function RichMathText({ text, className = '' }: RichMathTextProps) {
  const normalized = useMemo(() => normalizeMixedMathText(text || ''), [text]);

  const segments = useMemo(() => {
    const out: Array<{ kind: 'text' | 'inline' | 'display'; value: string }> = [];
    let lastIndex = 0;
    MATH_TOKEN_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = MATH_TOKEN_REGEX.exec(normalized)) !== null) {
      if (match.index > lastIndex) {
        out.push({ kind: 'text', value: normalized.slice(lastIndex, match.index) });
      }
      const token = match[0];
      if (token.startsWith('$$') || token.startsWith('\\[')) {
        out.push({ kind: 'display', value: token });
      } else {
        out.push({ kind: 'inline', value: token });
      }
      lastIndex = match.index + token.length;
    }
    if (lastIndex < normalized.length) {
      out.push({ kind: 'text', value: normalized.slice(lastIndex) });
    }
    return out;
  }, [normalized]);

  return (
    <span className={className}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'display') {
          return <MathBlock key={idx} latex={seg.value} displayMode={true} />;
        }
        if (seg.kind === 'inline') {
          return <MathBlock key={idx} latex={seg.value} displayMode={false} className="mx-0.5" />;
        }
        return <Fragment key={idx}>{seg.value}</Fragment>;
      })}
    </span>
  );
}
