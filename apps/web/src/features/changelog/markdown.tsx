import type { ReactNode } from 'react';

/**
 * Just enough Markdown for the release notes that release-please writes into CHANGELOG.md:
 * headings, bullet lists, paragraphs, links, bold text and inline code. It renders to React
 * elements (never HTML strings), so nothing in the file can inject markup.
 */

export type ChangelogBlock =
  | { kind: 'heading'; level: 2 | 3 | 4; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'paragraph'; text: string };

/** Splits the changelog into blocks. The file's own `# Changelog` title is dropped. */
export function parseChangelog(source: string): ChangelogBlock[] {
  const blocks: ChangelogBlock[] = [];
  let items: string[] | null = null;

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '') {
      items = null;
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading !== null) {
      items = null;
      const level = heading[1]?.length ?? 0;
      // The page has its own h1; the file's title would duplicate it.
      if (level > 1) {
        blocks.push({ kind: 'heading', level: level as 2 | 3 | 4, text: heading[2] ?? '' });
      }
      continue;
    }

    const item = /^[*-]\s+(.*)$/.exec(line);
    if (item !== null) {
      if (items === null) {
        items = [];
        blocks.push({ kind: 'list', items });
      }
      items.push(item[1] ?? '');
      continue;
    }

    items = null;
    blocks.push({ kind: 'paragraph', text: line });
  }

  return blocks;
}

const INLINE = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g;

/** Renders links, bold text and inline code. Only http(s) links become anchors. */
export function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = new RegExp(INLINE.source, 'g');
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const key = `${keyPrefix}-${match.index}`;
    if (match[2] !== undefined) {
      out.push(
        <a key={key} href={match[2]} target="_blank" rel="noreferrer">
          {match[1]}
        </a>,
      );
    } else if (match[3] !== undefined) {
      out.push(<strong key={key}>{match[3]}</strong>);
    } else {
      out.push(<code key={key}>{match[4]}</code>);
    }
    last = pattern.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function ChangelogMarkdown({ source }: { source: string }) {
  return (
    <>
      {parseChangelog(source).map((block, index) => {
        const key = `${block.kind}-${index}`;
        switch (block.kind) {
          case 'heading': {
            const Tag = `h${block.level}` as 'h2' | 'h3' | 'h4';
            return <Tag key={key}>{renderInline(block.text, key)}</Tag>;
          }
          case 'list':
            return (
              <ul key={key}>
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{renderInline(item, `${key}-${itemIndex}`)}</li>
                ))}
              </ul>
            );
          case 'paragraph':
            return <p key={key}>{renderInline(block.text, key)}</p>;
        }
      })}
    </>
  );
}
