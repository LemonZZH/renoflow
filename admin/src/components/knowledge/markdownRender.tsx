import { UserOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';
import type { DirectoryUser } from '@/services/api';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function renderUserMentionsOnly(
  text: string,
  userLookup: Map<string, DirectoryUser>,
  nameRegex: RegExp | null,
  onSelectUser: (userId: string) => void,
  keyPrefix: string,
): ReactNode[] {
  if (!nameRegex) return [text];
  const parts = text.split(nameRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    const normalized = part.startsWith('@') ? part.slice(1) : part;
    const matched = userLookup.get(normalized);
    if (matched) {
      return (
        <button
          key={`${keyPrefix}-u-${idx}`}
          type="button"
          className="rag-inline-user"
          onClick={() => onSelectUser(matched.id)}
        >
          <UserOutlined aria-hidden="true" />
          <span>{part}</span>
        </button>
      );
    }
    return <span key={`${keyPrefix}-t-${idx}`}>{part}</span>;
  });
}

export function renderInlineRichText(
  text: string,
  mentionedUsers: DirectoryUser[],
  onSelectUser: (userId: string) => void,
): ReactNode[] {
  const userLookup = new Map<string, DirectoryUser>();
  const names: string[] = [];
  for (const u of mentionedUsers) {
    if (u.name && u.name.length >= 2) {
      userLookup.set(u.name, u);
      names.push(u.name);
    }
    if (u.real_name && u.real_name.length >= 2) {
      userLookup.set(u.real_name, u);
      names.push(u.real_name);
    }
  }
  const uniqueNames = Array.from(new Set(names)).sort(
    (a, b) => b.length - a.length,
  );
  const nameRegex = uniqueNames.length
    ? new RegExp(`(@?(?:${uniqueNames.map(escapeRegExp).join('|')}))`, 'g')
    : null;
  const tokenRegex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\sp\.\d+\])/g;
  const parts = text.split(tokenRegex);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`b-${idx}`}>
          {renderUserMentionsOnly(
            part.slice(2, -2),
            userLookup,
            nameRegex,
            onSelectUser,
            `b${idx}`,
          )}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={`em-${idx}`} className="rag-inline-em">
          {renderUserMentionsOnly(
            part.slice(1, -1),
            userLookup,
            nameRegex,
            onSelectUser,
            `em${idx}`,
          )}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code key={`code-${idx}`} className="rag-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (/^\[[^\]]+\sp\.\d+\]$/.test(part)) {
      return (
        <span key={`c-${idx}`} className="rag-inline-cite">
          {part}
        </span>
      );
    }
    return (
      <span key={`s-${idx}`}>
        {renderUserMentionsOnly(
          part,
          userLookup,
          nameRegex,
          onSelectUser,
          `s${idx}`,
        )}
      </span>
    );
  });
}

function splitTableCells(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }
  return trimmed
    .split(/(?<!\\)\|/)
    .map((cell) => cell.replace(/\\\|/g, '|').trim());
}

function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.includes('-')) return false;
  return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(t);
}

function isTableRow(line: string): boolean {
  const t = line.trim();
  if (!t || !t.includes('|')) return false;
  const cells = splitTableCells(t);
  return cells.length >= 2;
}

function parseTableAlignments(
  sepLine: string,
): ('left' | 'center' | 'right')[] {
  return splitTableCells(sepLine).map((cell) => {
    const c = cell.trim();
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    return 'left';
  });
}

export function renderFormattedAnswer(
  text: string,
  mentionedUsers: DirectoryUser[],
  onSelectUser: (userId: string) => void,
): ReactNode {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      if (blocks.length > 0) {
        blocks.push(<div key={`sp-${i}`} className="rag-msg-gap" />);
      }
      i += 1;
      continue;
    }

    // GFM Markdown Table: header row + separator row (allow an optional blank line between them)
    if (isTableRow(trimmed)) {
      let sepIdx = i + 1;
      if (sepIdx < lines.length && !lines[sepIdx].trim()) {
        sepIdx += 1;
      }
      if (sepIdx < lines.length && isTableSeparator(lines[sepIdx])) {
        const headers = splitTableCells(trimmed);
        const aligns = parseTableAlignments(lines[sepIdx]);
        const bodyRows: string[][] = [];
        let j = sepIdx + 1;
        while (j < lines.length) {
          const nextTrim = lines[j].trim();
          if (!nextTrim) {
            if (j + 1 < lines.length && isTableRow(lines[j + 1])) {
              j += 1;
              continue;
            }
            break;
          }
          if (!isTableRow(nextTrim) || isTableSeparator(nextTrim)) break;
          bodyRows.push(splitTableCells(nextTrim));
          j += 1;
        }
        blocks.push(
          <div key={`tbl-${i}`} className="rag-md-table-wrap">
            <table className="rag-md-table">
              <thead>
                <tr>
                  {headers.map((h, colIdx) => (
                    <th
                      key={`th-${colIdx}`}
                      style={{ textAlign: aligns[colIdx] || 'left' }}
                    >
                      {renderInlineRichText(h, mentionedUsers, onSelectUser)}
                    </th>
                  ))}
                </tr>
              </thead>
              {bodyRows.length > 0 && (
                <tbody>
                  {bodyRows.map((row, rowIdx) => (
                    <tr key={`tr-${rowIdx}`}>
                      {headers.map((_, colIdx) => (
                        <td
                          key={`td-${rowIdx}-${colIdx}`}
                          style={{ textAlign: aligns[colIdx] || 'left' }}
                        >
                          {renderInlineRichText(
                            row[colIdx] || '',
                            mentionedUsers,
                            onSelectUser,
                          )}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>,
        );
        i = j;
        continue;
      }
    }

    // Markdown heading
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push(
        <div
          key={`h-${i}`}
          className={`rag-md-heading level-${headingMatch[1].length}`}
        >
          {renderInlineRichText(headingMatch[2], mentionedUsers, onSelectUser)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${i}`} className="rag-md-hr" />);
      i += 1;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('> ')) {
      blocks.push(
        <blockquote key={`bq-${i}`} className="rag-md-quote">
          {renderInlineRichText(trimmed.slice(2), mentionedUsers, onSelectUser)}
        </blockquote>,
      );
      i += 1;
      continue;
    }

    // Unordered list item
    if (
      trimmed.startsWith('- ') ||
      trimmed.startsWith('* ') ||
      trimmed.startsWith('• ')
    ) {
      blocks.push(
        <div key={`li-${i}`} className="rag-msg-bullet">
          <span className="rag-msg-dot" aria-hidden="true" />
          <div>
            {renderInlineRichText(
              trimmed.slice(2),
              mentionedUsers,
              onSelectUser,
            )}
          </div>
        </div>,
      );
      i += 1;
      continue;
    }

    // Ordered list item
    const orderedMatch = /^(\d+)\.\s+(.+)$/.exec(trimmed);
    if (orderedMatch) {
      blocks.push(
        <div key={`ol-${i}`} className="rag-msg-ordered">
          <span className="rag-msg-ord-num">{orderedMatch[1]}.</span>
          <div>
            {renderInlineRichText(
              orderedMatch[2],
              mentionedUsers,
              onSelectUser,
            )}
          </div>
        </div>,
      );
      i += 1;
      continue;
    }

    blocks.push(
      <p key={`p-${i}`} className="rag-msg-para">
        {renderInlineRichText(rawLine, mentionedUsers, onSelectUser)}
      </p>,
    );
    i += 1;
  }

  return blocks;
}
