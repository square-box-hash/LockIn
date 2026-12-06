import { useMemo } from 'react';
import katex from 'katex';

interface Segment {
  math: boolean;
  value: string;
  display: boolean;
}

/** Split "$...$" and "$$...$$" runs out of plain text. */
export function splitMath(text: string): Segment[] {
  const out: Segment[] = [];
  const pattern = /\$\$([^$]+)\$\$|\$([^$]+)\$/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) out.push({ math: false, value: text.slice(last, match.index), display: false });
    if (match[1] !== undefined) {
      out.push({ math: true, value: match[1], display: true });
    } else {
      out.push({ math: true, value: match[2], display: false });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ math: false, value: text.slice(last), display: false });
  return out;
}

/** Renders LaTeX with KaTeX. Never throws on bad input: shows the raw text instead. */
export function MathText({ text, block = false }: { text: string; block?: boolean }) {
  const segments = useMemo(() => splitMath(text), [text]);

  if (block) {
    const only = segments.filter((s) => s.value.trim() !== '');
    if (only.length === 1 && only[0].math) {
      const html = safeRender(only[0].value, true);
      return <div dangerouslySetInnerHTML={{ __html: html }} />;
    }
  }

  return (
    <>
      {segments.map((segment, i) => {
        if (!segment.math) return <span key={i}>{segment.value}</span>;
        const html = safeRender(segment.value, segment.display);
        return <span key={i} dangerouslySetInnerHTML={{ __html: html }} />;
      })}
    </>
  );
}

function safeRender(latex: string, display: boolean): string {
  try {
    return katex.renderToString(latex, {
      displayMode: display,
      throwOnError: false,
      strict: false,
      trust: false,
    });
  } catch {
    return latex;
  }
}
