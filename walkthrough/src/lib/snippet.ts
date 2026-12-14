/**
 * Cut a piece of C source out of a real repo file, found by text anchors
 * instead of line numbers, so the video can't silently show stale code.
 *
 * Starts at the line containing `startAnchor`. Ends at the line containing
 * `endAnchor` (inclusive) or, without one, at the first line that is just "}"
 * (the end of a top-level function in this codebase's style).
 */
export function snippet(source: string, startAnchor: string, endAnchor?: string): string {
  const lines = source.split('\n');
  const start = lines.findIndex(l => l.includes(startAnchor));
  if (start < 0) {
    throw new Error(`snippet: start anchor not found in source: "${startAnchor}"`);
  }
  const isEnd = endAnchor ? (l: string) => l.includes(endAnchor) : (l: string) => l === '}' || l === '};';
  const end = lines.findIndex((l, i) => i >= start && (i > start || endAnchor) && isEnd(l));
  if (end < 0) {
    throw new Error(`snippet: end not found after "${startAnchor}": "${endAnchor ?? '}'}"`);
  }
  return lines.slice(start, end + 1).join('\n');
}
