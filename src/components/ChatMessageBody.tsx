import { Fragment, type ReactNode } from 'react';
import { stripMoodTags } from '../utils/tavernStore';

interface ChatMessageBodyProps {
  text: string;
}

function renderInline(line: string): ReactNode[] {
  // Tokenize **bold**, `code`, and single *action/expression* safely using pure React nodes (never raw HTML)
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*(?!\s)[^*\n]+?(?<!\s)\*)/g;
  const parts = line.split(pattern);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 mx-0.5 text-[12.5px] font-mono bg-subtle text-brand-text rounded"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (
      part.startsWith('*') &&
      part.endsWith('*') &&
      !part.startsWith('**') &&
      part.length > 2
    ) {
      return (
        <em key={idx} className="italic text-ink-2">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}

export function ChatMessageBody({ text }: ChatMessageBodyProps) {
  const cleanText = stripMoodTags(text);
  const blocks = cleanText.split(/(```[\s\S]*?```)/g).filter(Boolean);

  return (
    <div className="space-y-2 text-[13.5px] leading-6 text-ink break-words">
      {blocks.map((block, bIdx) => {
        if (block.startsWith('```') && block.endsWith('```')) {
          const inner = block
            .replace(/^```[^\n]*\n?/, '')
            .replace(/\n?```$/, '');
          return (
            <pre
              key={bIdx}
              className="p-3 rounded-lg bg-subtle border border-line overflow-x-auto text-xs font-mono text-ink leading-5 whitespace-pre-wrap"
            >
              {inner}
            </pre>
          );
        }

        const lines = block.split('\n');
        const elements: ReactNode[] = [];
        let listItems: string[] = [];
        let listOrdered = false;

        const flushList = (keySuffix: number) => {
          if (listItems.length === 0) return;
          const items = listItems;
          listItems = [];
          if (listOrdered) {
            elements.push(
              <ol
                key={`ol-${bIdx}-${keySuffix}`}
                className="list-decimal pl-5 space-y-1 text-ink"
              >
                {items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ol>
            );
          } else {
            elements.push(
              <ul
                key={`ul-${bIdx}-${keySuffix}`}
                className="list-disc pl-5 space-y-1 text-ink"
              >
                {items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          }
        };

        lines.forEach((rawLine, lIdx) => {
          const line = rawLine.trim();
          if (!line) {
            flushList(lIdx);
            return;
          }

          const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
          if (headingMatch) {
            flushList(lIdx);
            elements.push(
              <h4
                key={`h-${bIdx}-${lIdx}`}
                className="text-[13.5px] font-semibold text-brand-text pt-1"
              >
                {renderInline(headingMatch[1])}
              </h4>
            );
            return;
          }

          const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
          if (bulletMatch) {
            if (listItems.length > 0 && listOrdered) {
              flushList(lIdx);
            }
            listOrdered = false;
            listItems.push(bulletMatch[1]);
            return;
          }

          const orderedMatch = line.match(/^\d+[.)、]\s+(.+)$/);
          if (orderedMatch) {
            if (listItems.length > 0 && !listOrdered) {
              flushList(lIdx);
            }
            listOrdered = true;
            listItems.push(orderedMatch[1]);
            return;
          }

          flushList(lIdx);
          elements.push(
            <p key={`p-${bIdx}-${lIdx}`} className="text-ink">
              {renderInline(line)}
            </p>
          );
        });

        flushList(lines.length);
        return <Fragment key={bIdx}>{elements}</Fragment>;
      })}
    </div>
  );
}
