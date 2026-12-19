'use client';

import type { ReactNode } from 'react';

/**
 * Pure React HTML syntax highlighter (zero `dangerouslySetInnerHTML`).
 * High-contrast vibrant dark editor palette:
 * - Tag names (`script`, `button`): rose (`#f472b6`)
 * - Attributes (`src`, `async`, `data-*`): sky (`#38bdf8`)
 * - String values: emerald (`#34d399`), numeric strings: amber (`#fbbf24`)
 * - Punctuation (`<`, `>`, `=`, `/`): muted slate (`#7d8590`)
 * - Plain text content: warm white (`#f1f5f9`)
 */
function renderAttributes(
  attrChunk: string,
  keyPrefix: string
): ReactNode[] {
  const nodes: ReactNode[] = [];
  const attrRe =
    /(\s+)([a-zA-Z_:][\w:.-]*)(?:(=)("([^"]*)"|'([^']*)'))?/g;
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;

  while ((m = attrRe.exec(attrChunk)) !== null) {
    if (m.index > last) {
      nodes.push(
        <span key={`${keyPrefix}-r-${k++}`} className="text-[#e6edf3]">
          {attrChunk.slice(last, m.index)}
        </span>
      );
    }
    const [, space, name, eq, fullVal, dqVal, sqVal] = m;
    nodes.push(<span key={`${keyPrefix}-s-${k++}`}>{space}</span>);
    nodes.push(
      <span key={`${keyPrefix}-n-${k++}`} className="text-[#38bdf8]">
        {name}
      </span>
    );
    if (eq && fullVal) {
      const inner = dqVal ?? sqVal ?? '';
      const isNum = /^\d+(\.\d+)?$/.test(inner);
      nodes.push(
        <span key={`${keyPrefix}-e-${k++}`} className="text-[#7d8590]">
          {eq}
        </span>
      );
      nodes.push(
        <span
          key={`${keyPrefix}-v-${k++}`}
          className={isNum ? 'text-[#fbbf24]' : 'text-[#34d399]'}
        >
          {fullVal}
        </span>
      );
    }
    last = m.index + m[0].length;
  }

  if (last < attrChunk.length) {
    nodes.push(
      <span key={`${keyPrefix}-tail`} className="text-[#e6edf3]">
        {attrChunk.slice(last)}
      </span>
    );
  }
  return nodes;
}

function tokenizeHtmlLine(
  line: string,
  lineIdx: number,
  inOpenTag: boolean
): { nodes: ReactNode[]; nextInOpenTag: boolean } {
  const nodes: ReactNode[] = [];
  let k = 0;

  // Continuation lines inside a multi-line opening tag (e.g. `  data-merchant="0x..."` or `>`)
  if (inOpenTag) {
    const closeIdx = line.indexOf('>');
    if (closeIdx === -1) {
      return {
        nodes: renderAttributes(line, `${lineIdx}-ma`),
        nextInOpenTag: true,
      };
    }
    const before = line.slice(0, closeIdx);
    const after = line.slice(closeIdx + 1);
    if (before) {
      nodes.push(...renderAttributes(before, `${lineIdx}-mb`));
    }
    nodes.push(
      <span key={`${lineIdx}-gt`} className="text-[#7d8590]">
        &gt;
      </span>
    );
    if (after) {
      nodes.push(
        <span key={`${lineIdx}-af`} className="text-[#f1f5f9]">
          {after}
        </span>
      );
    }
    return { nodes, nextInOpenTag: false };
  }

  // Standard line: scan `<tag ...>` / `</tag>` / unclosed `<tag ...` and keep plain text crisp white
  const tagRe = /(<\/?)([a-zA-Z][\w-]*)([^>]*)(>)?/g;
  let last = 0;
  let stillOpen = false;
  let m: RegExpExecArray | null;

  while ((m = tagRe.exec(line)) !== null) {
    if (m.index > last) {
      nodes.push(
        <span key={`${lineIdx}-txt-${k++}`} className="text-[#f1f5f9]">
          {line.slice(last, m.index)}
        </span>
      );
    }
    const [, openBracket, tagName, attrs, closeBracket] = m;
    nodes.push(
      <span key={`${lineIdx}-ob-${k++}`} className="text-[#7d8590]">
        {openBracket}
      </span>
    );
    nodes.push(
      <span key={`${lineIdx}-tn-${k++}`} className="text-[#f472b6]">
        {tagName}
      </span>
    );
    if (attrs) {
      nodes.push(...renderAttributes(attrs, `${lineIdx}-at-${k++}`));
    }
    if (closeBracket) {
      nodes.push(
        <span key={`${lineIdx}-cb-${k++}`} className="text-[#7d8590]">
          {closeBracket}
        </span>
      );
    } else {
      stillOpen = true;
    }
    last = m.index + m[0].length;
  }

  if (last < line.length) {
    nodes.push(
      <span key={`${lineIdx}-end`} className="text-[#f1f5f9]">
        {line.slice(last)}
      </span>
    );
  }

  return { nodes, nextInOpenTag: stillOpen };
}

export function HtmlCodeBlock({
  code,
  filename = 'checkout.html',
  langLabel = 'HTML',
  onCopy,
  copied = false,
}: {
  code: string;
  filename?: string;
  langLabel?: string;
  onCopy?: () => void;
  copied?: boolean;
}) {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  let openTag = false;
  const renderedLines = lines.map((line, idx) => {
    const res = tokenizeHtmlLine(line, idx, openTag);
    openTag = res.nextInOpenTag;
    return res.nodes;
  });

  return (
    <div className="overflow-hidden rounded-xl border border-[#1e2633] bg-[#0d1117]">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] bg-[#161b22] px-4 py-2 text-[11px] font-mono">
        <span className="text-[#8b949e] truncate">{filename}</span>
        <div className="flex items-center gap-2 shrink-0">
          <span className="rounded bg-[#38bdf8]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#38bdf8]">
            {langLabel}
          </span>
          {onCopy && (
            <button
              type="button"
              onClick={onCopy}
              className="rounded-md bg-white/[0.08] px-2 py-0.5 font-sans text-[11px] font-semibold text-[#e6edf3] hover:bg-white/[0.15] transition-colors cursor-pointer"
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          )}
        </div>
      </div>
      <pre className="overflow-x-auto px-4 py-3.5 text-[12px] font-mono leading-relaxed">
        <code>
          {renderedLines.map((nodes, idx) => (
            <div key={idx} className="flex">
              <span
                aria-hidden="true"
                className="w-7 shrink-0 select-none pr-3 text-right text-[#484f58] tabular-nums"
              >
                {idx + 1}
              </span>
              <span className="whitespace-pre">{nodes}</span>
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}
