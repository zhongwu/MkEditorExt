// A line diff for the change bars at the left of the editor. No dependency on the `vscode` module,
// so it can be unit-tested and used by the webview too.

/** A change in the new text. Lines are zero-based; `[from, to)` are lines of the new text. */
export type LineChange =
  | { kind: 'added' | 'modified'; from: number; to: number }
  /** Lines were removed after the first `at` lines of the new text. */
  | { kind: 'deleted'; at: number };

/** A diff hunk with half-open zero-based line ranges in both the old and new texts. */
export interface DiffHunk {
  kind: 'added' | 'modified' | 'deleted';
  /** Zero-based half-open line range `[oldFrom, oldTo)` in `oldLines`. */
  oldFrom: number;
  oldTo: number;
  /** Zero-based half-open line range `[newFrom, newTo)` in `newLines`. */
  newFrom: number;
  newTo: number;
}

/** Maximum edit distance explored before falling back to one combined hunk. */
const MAX_EDITS = 4000;

/** The hunks that turn `oldLines` into `newLines`, in order. */
export function diffHunks(oldLines: readonly string[], newLines: readonly string[]): DiffHunk[] {
  let start = 0;
  while (
    start < oldLines.length &&
    start < newLines.length &&
    oldLines[start] === newLines[start]
  ) {
    start++;
  }
  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (oldEnd > start && newEnd > start && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const m = oldEnd - start;
  const n = newEnd - start;
  if (m === 0 && n === 0) return [];

  const hunks: DiffHunk[] = [];
  const pushHunk = (oldFrom: number, removed: number, newFrom: number, added: number) => {
    if (removed === 0 && added === 0) return;
    const kind: DiffHunk['kind'] = added === 0 ? 'deleted' : removed > 0 ? 'modified' : 'added';
    hunks.push({
      kind,
      oldFrom,
      oldTo: oldFrom + removed,
      newFrom,
      newTo: newFrom + added,
    });
  };

  if (m === 0 || n === 0) {
    pushHunk(start, m, start, n);
    return hunks;
  }

  // Myers O((M + N)D) shortest-edit-script diff.
  const maxD = Math.min(m + n, MAX_EDITS);
  const offset = maxD;
  const v = new Int32Array(2 * maxD + 1);
  const trace: Int32Array[] = [];
  let reached = false;
  for (let d = 0; d <= maxD; d++) {
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]);
      let x = down ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < m && y < n && oldLines[start + x] === newLines[start + y]) {
        x++;
        y++;
      }
      v[offset + k] = x;
      if (x >= m && y >= n) {
        reached = true;
        break;
      }
    }
    trace.push(v.slice(offset - d, offset + d + 1));
    if (reached) break;
  }

  if (!reached) {
    pushHunk(start, m, start, n);
    return hunks;
  }

  const steps: ('equal' | 'insert' | 'delete')[] = [];
  let x = m;
  let y = n;
  for (let d = trace.length - 1; d >= 1; d--) {
    const prev = trace[d - 1];
    const k = x - y;
    const down = k === -d || (k !== d && prev[k - 1 + (d - 1)] < prev[k + 1 + (d - 1)]);
    const prevK = down ? k + 1 : k - 1;
    const prevX = prev[prevK + (d - 1)];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      steps.push('equal');
      x--;
      y--;
    }
    if (down) {
      steps.push('insert');
      y--;
    } else {
      steps.push('delete');
      x--;
    }
  }
  while (x > 0 && y > 0) {
    steps.push('equal');
    x--;
    y--;
  }

  let removed = 0;
  let added = 0;
  let i = 0;
  let j = 0;
  let oldHunkStart = 0;
  let newHunkStart = 0;
  const flush = () => {
    pushHunk(start + oldHunkStart, removed, start + newHunkStart, added);
    removed = 0;
    added = 0;
  };
  for (let s = steps.length - 1; s >= 0; s--) {
    const step = steps[s];
    if (step === 'equal') {
      flush();
      i++;
      j++;
      oldHunkStart = i;
      newHunkStart = j;
    } else if (step === 'delete') {
      if (removed === 0 && added === 0) {
        oldHunkStart = i;
        newHunkStart = j;
      }
      removed++;
      i++;
    } else {
      if (removed === 0 && added === 0) {
        oldHunkStart = i;
        newHunkStart = j;
      }
      added++;
      j++;
    }
  }
  flush();
  return hunks;
}

/** The changes that turn `oldLines` into `newLines`, in order. */
export function diffLines(oldLines: readonly string[], newLines: readonly string[]): LineChange[] {
  return diffHunks(oldLines, newLines).map((hunk) =>
    hunk.kind === 'deleted'
      ? { kind: 'deleted', at: hunk.newFrom }
      : { kind: hunk.kind, from: hunk.newFrom, to: hunk.newTo },
  );
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

/**
 * Finds the changed middle slice between two lines by trimming their common prefix and suffix
 * without splitting surrogate pairs.
 */
export function inlineDiffSpan(
  oldLine: string,
  newLine: string,
): { prefix: number; oldEnd: number; newEnd: number } {
  const minLen = Math.min(oldLine.length, newLine.length);
  let prefix = 0;
  while (prefix < minLen && oldLine.charCodeAt(prefix) === newLine.charCodeAt(prefix)) {
    prefix++;
  }
  if (
    prefix > 0 &&
    isHighSurrogate(oldLine.charCodeAt(prefix - 1)) &&
    (isLowSurrogate(oldLine.charCodeAt(prefix)) || isLowSurrogate(newLine.charCodeAt(prefix)))
  ) {
    prefix--;
  }
  let suffix = 0;
  const maxSuffix = minLen - prefix;
  while (
    suffix < maxSuffix &&
    oldLine.charCodeAt(oldLine.length - 1 - suffix) ===
      newLine.charCodeAt(newLine.length - 1 - suffix)
  ) {
    suffix++;
  }
  if (
    suffix > 0 &&
    isLowSurrogate(oldLine.charCodeAt(oldLine.length - suffix)) &&
    (isHighSurrogate(oldLine.charCodeAt(oldLine.length - suffix - 1)) ||
      isHighSurrogate(newLine.charCodeAt(newLine.length - suffix - 1)))
  ) {
    suffix--;
  }
  return {
    prefix,
    oldEnd: oldLine.length - suffix,
    newEnd: newLine.length - suffix,
  };
}

/** Zero-based inclusive visual line range `[start, end]` for `hunk` in a `docLines`-line doc. */
export function hunkLineRange(hunk: DiffHunk, docLines: number): { start: number; end: number } {
  if (hunk.kind === 'deleted') {
    const line = Math.min(hunk.newFrom, Math.max(0, docLines - 1));
    return { start: line, end: line };
  }
  return {
    start: hunk.newFrom,
    end: Math.max(hunk.newFrom, hunk.newTo - 1),
  };
}

/**
 * Returns the index of the hunk whose visual line range overlaps `[fromLine, toLine]`, or null.
 * When multiple hunks overlap, `preferBottom` picks the last match instead of the first.
 */
export function findHunkAtLines(
  hunks: readonly DiffHunk[],
  docLines: number,
  fromLine: number,
  toLine: number,
  preferBottom = false,
): number | null {
  let found: number | null = null;
  for (let i = 0; i < hunks.length; i++) {
    const range = hunkLineRange(hunks[i], docLines);
    if (range.start <= toLine && range.end >= fromLine) {
      if (!preferBottom) return i;
      found = i;
    }
  }
  return found;
}

/**
 * Picks the next or previous hunk index relative to `cursorLine` (with wrap-around), or steps
 * circularly from `currentIndex` when the cursor is still within that hunk.
 */
export function findNextHunkIndex(
  hunks: readonly DiffHunk[],
  docLines: number,
  cursorLine: number,
  currentIndex: number | null,
  direction: 'next' | 'previous',
): number | null {
  if (hunks.length === 0) return null;
  if (currentIndex !== null && currentIndex >= 0 && currentIndex < hunks.length) {
    const active = hunkLineRange(hunks[currentIndex], docLines);
    if (cursorLine >= active.start && cursorLine <= active.end) {
      return direction === 'next'
        ? (currentIndex + 1) % hunks.length
        : (currentIndex - 1 + hunks.length) % hunks.length;
    }
  }
  if (direction === 'next') {
    for (let i = 0; i < hunks.length; i++) {
      if (hunkLineRange(hunks[i], docLines).start > cursorLine) return i;
    }
    return 0;
  }
  for (let i = hunks.length - 1; i >= 0; i--) {
    if (hunkLineRange(hunks[i], docLines).end < cursorLine) return i;
  }
  return hunks.length - 1;
}

/** Minimal single-range replacement that reverts `hunk` back to `oldLines`. */
export function revertHunkEdit(
  doc: { lines: number; length: number; line(n: number): { from: number; to: number } },
  oldLines: readonly string[],
  hunk: DiffHunk,
): { from: number; to: number; insert: string } {
  if (hunk.kind === 'modified') {
    return {
      from: doc.line(hunk.newFrom + 1).from,
      to: doc.line(hunk.newTo).to,
      insert: oldLines.slice(hunk.oldFrom, hunk.oldTo).join('\n'),
    };
  }
  if (hunk.kind === 'added') {
    if (hunk.newFrom === 0 && hunk.newTo >= doc.lines) {
      return { from: 0, to: doc.length, insert: '' };
    }
    if (hunk.newTo < doc.lines) {
      return {
        from: doc.line(hunk.newFrom + 1).from,
        to: doc.line(hunk.newTo + 1).from,
        insert: '',
      };
    }
    return {
      from: doc.line(hunk.newFrom).to,
      to: doc.line(hunk.newTo).to,
      insert: '',
    };
  }
  const restored = oldLines.slice(hunk.oldFrom, hunk.oldTo).join('\n');
  if (hunk.newFrom < doc.lines) {
    const pos = doc.line(hunk.newFrom + 1).from;
    return { from: pos, to: pos, insert: restored + '\n' };
  }
  const pos = doc.line(doc.lines).to;
  return { from: pos, to: pos, insert: '\n' + restored };
}
