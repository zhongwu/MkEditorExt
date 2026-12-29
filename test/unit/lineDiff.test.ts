import { describe, expect, it } from 'vitest';
import { Text } from '@codemirror/state';
import {
  diffHunks,
  diffLines,
  findHunkAtLines,
  findNextHunkIndex,
  hunkLineRange,
  inlineDiffSpan,
  revertHunkEdit,
} from '../../src/lineDiff';
import { createRandom } from './helpers';

const lines = (text: string) => (text === '' ? [] : text.split(','));

function applyOffsetEdit(text: string, edit: { from: number; to: number; insert: string }): string {
  return text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
}

describe('diffLines', () => {
  it('reports nothing for equal text', () => {
    expect(diffLines(lines('a,b,c'), lines('a,b,c'))).toEqual([]);
  });

  it('finds added lines', () => {
    expect(diffLines(lines('a,c'), lines('a,b,c'))).toEqual([{ kind: 'added', from: 1, to: 2 }]);
    expect(diffLines(lines('a'), lines('a,b,c'))).toEqual([{ kind: 'added', from: 1, to: 3 }]);
    expect(diffLines([], lines('a,b'))).toEqual([{ kind: 'added', from: 0, to: 2 }]);
  });

  it('finds changed lines', () => {
    expect(diffLines(lines('a,b,c'), lines('a,X,c'))).toEqual([
      { kind: 'modified', from: 1, to: 2 },
    ]);
    expect(diffLines(lines('a,b,c'), lines('a,X,Y,c'))).toEqual([
      { kind: 'modified', from: 1, to: 3 },
    ]);
  });

  it('finds removed lines, by the number of lines before them', () => {
    expect(diffLines(lines('a,b,c'), lines('a,c'))).toEqual([{ kind: 'deleted', at: 1 }]);
    expect(diffLines(lines('a,b'), lines('a'))).toEqual([{ kind: 'deleted', at: 1 }]);
    expect(diffLines(lines('a,b'), lines('b'))).toEqual([{ kind: 'deleted', at: 0 }]);
    expect(diffLines(lines('a,b'), [])).toEqual([{ kind: 'deleted', at: 0 }]);
  });

  it('keeps separate changes apart', () => {
    expect(diffLines(lines('a,b,c,d,e,f'), lines('a,B,c,d,e,f,g'))).toEqual([
      { kind: 'modified', from: 1, to: 2 },
      { kind: 'added', from: 6, to: 7 },
    ]);
    expect(diffLines(lines('a,b,c,d,e'), lines('a,c,d,X,e'))).toEqual([
      { kind: 'deleted', at: 1 },
      { kind: 'added', from: 3, to: 4 },
    ]);
  });

  it('copes with a large difference without a huge table', () => {
    const old = Array.from({ length: 3000 }, (_, i) => `old ${i}`);
    const next = Array.from({ length: 3000 }, (_, i) => `new ${i}`);
    expect(diffLines(old, next)).toEqual([{ kind: 'modified', from: 0, to: 3000 }]);
  });

  it('keeps far-apart edits separate in large files', () => {
    const old = Array.from({ length: 2500 }, (_, i) => `line ${i}`);
    const next = [...old];
    next[0] = 'changed first';
    next[2499] = 'changed last';
    expect(diffLines(old, next)).toEqual([
      { kind: 'modified', from: 0, to: 1 },
      { kind: 'modified', from: 2499, to: 2500 },
    ]);
  });
});

describe('diffHunks', () => {
  it('returns old and new line ranges for added, modified and deleted hunks', () => {
    expect(diffHunks(lines('a,b,c,d,e'), lines('a,X,c,e,f'))).toEqual([
      { kind: 'modified', oldFrom: 1, oldTo: 2, newFrom: 1, newTo: 2 },
      { kind: 'deleted', oldFrom: 3, oldTo: 4, newFrom: 3, newTo: 3 },
      { kind: 'added', oldFrom: 5, oldTo: 5, newFrom: 4, newTo: 5 },
    ]);
  });

  it('falls back cleanly when MAX_EDITS is exceeded', () => {
    const old = Array.from({ length: 3000 }, (_, i) => `old ${i}`);
    const next = Array.from({ length: 3000 }, (_, i) => `new ${i}`);
    expect(diffHunks(old, next)).toEqual([
      { kind: 'modified', oldFrom: 0, oldTo: 3000, newFrom: 0, newTo: 3000 },
    ]);
  });
});

describe('inlineDiffSpan', () => {
  it('trims common prefix and suffix', () => {
    expect(inlineDiffSpan('hello world!', 'hello brave world!')).toEqual({
      prefix: 6,
      oldEnd: 6,
      newEnd: 12,
    });
    expect(inlineDiffSpan('same', 'same')).toEqual({ prefix: 4, oldEnd: 4, newEnd: 4 });
    expect(inlineDiffSpan('abc', 'xyz')).toEqual({ prefix: 0, oldEnd: 3, newEnd: 3 });
  });

  it('does not split UTF-16 surrogate pairs', () => {
    const oldLine = 'x 😀 y';
    const newLine = 'x 😁 y';
    const span = inlineDiffSpan(oldLine, newLine);
    expect(span).toEqual({ prefix: 2, oldEnd: 4, newEnd: 4 });
    expect(oldLine.slice(span.prefix, span.oldEnd)).toBe('😀');
    expect(newLine.slice(span.prefix, span.newEnd)).toBe('😁');
  });
});

describe('hunkLineRange & findHunkAtLines', () => {
  it('maps hunks to inclusive visual line ranges', () => {
    expect(hunkLineRange({ kind: 'added', oldFrom: 1, oldTo: 1, newFrom: 1, newTo: 3 }, 5)).toEqual(
      { start: 1, end: 2 },
    );
    expect(
      hunkLineRange({ kind: 'deleted', oldFrom: 0, oldTo: 1, newFrom: 0, newTo: 0 }, 3),
    ).toEqual({ start: 0, end: 0 });
    expect(
      hunkLineRange({ kind: 'deleted', oldFrom: 2, oldTo: 3, newFrom: 3, newTo: 3 }, 3),
    ).toEqual({ start: 2, end: 2 });
  });

  it('finds overlapping hunks including collapsed multi-line spans and dual delete markers', () => {
    const hunks = diffHunks(['top', 'stay', 'bottom'], ['stay']);
    expect(hunks).toHaveLength(2);
    expect(findHunkAtLines(hunks, 1, 0, 0, false)).toBe(0);
    expect(findHunkAtLines(hunks, 1, 0, 0, true)).toBe(1);

    const blockHunks = diffHunks(['a', 'b', 'c', 'd', 'e'], ['a', 'B', 'c', 'D', 'e']);
    expect(findHunkAtLines(blockHunks, 5, 1, 4, false)).toBe(0);
    expect(findHunkAtLines(blockHunks, 5, 1, 4, true)).toBe(1);
    expect(findHunkAtLines(blockHunks, 5, 2, 2)).toBeNull();
  });
});

describe('findNextHunkIndex', () => {
  const hunks = diffHunks(['0', '1', '2', '3', '4', '5', '6'], ['0', 'A', 'B', '3', '4', 'C', '6']);

  it('returns null when there are no hunks', () => {
    expect(findNextHunkIndex([], 5, 0, null, 'next')).toBeNull();
    expect(findNextHunkIndex([], 5, 0, 0, 'previous')).toBeNull();
  });

  it('navigates relative to cursor with wrap-around', () => {
    expect(findNextHunkIndex(hunks, 7, 0, null, 'next')).toBe(0);
    expect(findNextHunkIndex(hunks, 7, 2, null, 'next')).toBe(1);
    expect(findNextHunkIndex(hunks, 7, 6, null, 'next')).toBe(0);

    expect(findNextHunkIndex(hunks, 7, 0, null, 'previous')).toBe(1);
    expect(findNextHunkIndex(hunks, 7, 4, null, 'previous')).toBe(0);
    expect(findNextHunkIndex(hunks, 7, 6, null, 'previous')).toBe(1);
  });

  it('steps circularly from active hunk while cursor remains inside it', () => {
    expect(findNextHunkIndex(hunks, 7, 1, 0, 'next')).toBe(1);
    expect(findNextHunkIndex(hunks, 7, 2, 0, 'previous')).toBe(1);
    expect(findNextHunkIndex(hunks, 7, 5, 1, 'next')).toBe(0);
    // Once cursor moves outside hunk 0, navigation follows cursor position.
    expect(findNextHunkIndex(hunks, 7, 6, 0, 'previous')).toBe(1);
  });
});

describe('revertHunkEdit', () => {
  it('reverts modified, added and deleted hunks at start, middle and end', () => {
    const cases: { old: string; cur: string; index: number }[] = [
      { old: 'a\nb\nc', cur: 'a\nX\nY\nc', index: 0 },
      { old: 'a\nc', cur: 'b\na\nc', index: 0 },
      { old: 'a\nc', cur: 'a\nb\nc', index: 0 },
      { old: 'a', cur: 'a\nb\nc', index: 0 },
      { old: 'a\n', cur: 'a', index: 0 },
      { old: 'a', cur: 'a\n', index: 0 },
      { old: 'a\nb\nc', cur: 'c', index: 0 },
      { old: 'a\nb\nc', cur: 'a\nc', index: 0 },
      { old: 'a\nb\nc', cur: 'a', index: 0 },
      { old: 'a\n', cur: '', index: 0 },
      { old: 'a\nb', cur: '', index: 0 },
      { old: '', cur: 'a\nb', index: 0 },
    ];
    for (const c of cases) {
      const oldArr = c.old.split('\n');
      const curArr = c.cur.split('\n');
      const hunks = diffHunks(oldArr, curArr);
      expect(hunks).toHaveLength(1);
      const edit = revertHunkEdit(Text.of(curArr), oldArr, hunks[c.index]);
      expect(applyOffsetEdit(c.cur, edit)).toBe(c.old);
    }
  });

  it('reverts a single hunk without touching other hunks', () => {
    const oldArr = ['one', 'two', 'three', 'four', 'five'];
    const curArr = ['ONE', 'two', 'three', 'four', 'FIVE'];
    const hunks = diffHunks(oldArr, curArr);
    expect(hunks).toHaveLength(2);
    const edit = revertHunkEdit(Text.of(curArr), oldArr, hunks[0]);
    expect(applyOffsetEdit(curArr.join('\n'), edit)).toBe('one\ntwo\nthree\nfour\nFIVE');
  });

  it('reproduces old text when reverting all hunks in reverse order (50 seeds)', () => {
    const words = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', ''];
    for (let seed = 1; seed <= 50; seed++) {
      const rng = createRandom(seed);
      const oldLen = 1 + rng.int(30);
      const oldArr = Array.from({ length: oldLen }, () => rng.pick(words));
      const curArr = [...oldArr];
      const ops = 1 + rng.int(10);
      for (let op = 0; op < ops; op++) {
        const at = rng.int(curArr.length + 1);
        const kind = rng.int(3);
        if (kind === 0) {
          curArr.splice(at, 0, `${rng.pick(words)}-${op}`);
        } else if (kind === 1 && curArr.length > 1) {
          curArr.splice(Math.min(at, curArr.length - 1), 1);
        } else if (curArr.length > 0) {
          curArr[Math.min(at, curArr.length - 1)] = `edited-${op}`;
        }
      }
      const hunks = diffHunks(oldArr, curArr);
      let text = curArr.join('\n');
      for (let i = hunks.length - 1; i >= 0; i--) {
        const doc = Text.of(text.split('\n'));
        text = applyOffsetEdit(text, revertHunkEdit(doc, oldArr, hunks[i]));
      }
      expect(text, `seed ${seed}`).toBe(oldArr.join('\n'));
    }
  });
});
