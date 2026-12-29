import { describe, expect, it } from 'vitest';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import {
  baseField,
  computeDiff,
  diffField,
  revertPeekSpec,
  setBase,
  setDiff,
  setPeek,
} from '../../webview/gitGutter';

function createDiffState(
  docText: string,
  baseText: string | null,
  extra: Extension[] = [],
): EditorState {
  let state = EditorState.create({
    doc: docText,
    extensions: [baseField, diffField, ...extra],
  });
  state = state.update({ effects: setBase.of(baseText) }).state;
  if (baseText !== null) {
    state = state.update({ effects: setDiff.of(computeDiff(state)) }).state;
  }
  return state;
}

function peekDecosList(decos: DecorationSet) {
  const found: {
    from: number;
    to: number;
    block: boolean;
    side: number;
    readOnly: boolean;
  }[] = [];
  const iter = decos.iter();
  while (iter.value) {
    const spec = iter.value.spec as {
      widget?: { readOnly?: boolean };
      block?: boolean;
      side?: number;
    };
    found.push({
      from: iter.from,
      to: iter.to,
      block: Boolean(spec.block),
      side: spec.side ?? 0,
      readOnly: Boolean(spec.widget?.readOnly),
    });
    iter.next();
  }
  return found;
}

describe('gitGutter diffField & peek state', () => {
  it('places peek widget decorations cleanly for added, modified and deleted hunks', () => {
    // Added line 1 ("zero"), modified line 3 ("two" -> "TWO"), deleted after line 5 ("five")
    const base = 'one\ntwo\nthree\nfour\nfive';
    const doc = 'zero\none\nTWO\nthree\nfour';
    let state = createDiffState(doc, base);
    const { hunks } = state.field(diffField);
    expect(hunks).toHaveLength(3);

    // Peek added hunk (below line 1)
    state = state.update({
      effects: setPeek.of({
        index: 0,
        trackedFrom: state.doc.line(1).from,
        trackedTo: state.doc.line(1).to,
      }),
    }).state;
    expect(peekDecosList(state.field(diffField).peekDecos)).toEqual([
      {
        from: state.doc.line(1).to,
        to: state.doc.line(1).to,
        block: true,
        side: 1,
        readOnly: false,
      },
    ]);

    // Peek modified hunk (below line 3)
    state = state.update({
      effects: setPeek.of({
        index: 1,
        trackedFrom: state.doc.line(3).from,
        trackedTo: state.doc.line(3).to,
      }),
    }).state;
    expect(peekDecosList(state.field(diffField).peekDecos)).toEqual([
      {
        from: state.doc.line(3).to,
        to: state.doc.line(3).to,
        block: true,
        side: 1,
        readOnly: false,
      },
    ]);

    // Peek deleted-at-end hunk (below last line)
    state = state.update({
      effects: setPeek.of({
        index: 2,
        trackedFrom: state.doc.line(5).from,
        trackedTo: state.doc.line(5).to,
      }),
    }).state;
    expect(peekDecosList(state.field(diffField).peekDecos)).toEqual([
      {
        from: state.doc.line(5).to,
        to: state.doc.line(5).to,
        block: true,
        side: 1,
        readOnly: false,
      },
    ]);

    // Deleted hunk in middle (above line following deletion)
    let midDel = createDiffState('one\nthree', 'one\ntwo\nthree');
    midDel = midDel.update({
      effects: setPeek.of({
        index: 0,
        trackedFrom: midDel.doc.line(2).from,
        trackedTo: midDel.doc.line(2).from,
      }),
    }).state;
    expect(peekDecosList(midDel.field(diffField).peekDecos)).toEqual([
      {
        from: midDel.doc.line(2).from,
        to: midDel.doc.line(2).from,
        block: true,
        side: -1,
        readOnly: false,
      },
    ]);
  });

  it('tracks edits before the peeked hunk and closes when the change is undone', () => {
    let state = createDiffState('a\nB\nc', 'a\nb\nc');
    state = state.update({
      effects: setPeek.of({
        index: 0,
        trackedFrom: state.doc.line(2).from,
        trackedTo: state.doc.line(2).to,
      }),
    }).state;

    // Insert a new line at top -> shifts tracked hunk to line 3
    state = state.update({ changes: { from: 0, to: 0, insert: 'top\n' } }).state;
    state = state.update({ effects: setDiff.of(computeDiff(state)) }).state;
    expect(state.field(diffField).peek).toEqual({
      index: 1,
      trackedFrom: state.doc.line(3).from,
      trackedTo: state.doc.line(3).to,
    });

    // Change 'B' back to 'b' -> hunk 1 disappears, so peek closes automatically
    const line3 = state.doc.line(3);
    state = state.update({ changes: { from: line3.from, to: line3.to, insert: 'b' } }).state;
    state = state.update({ effects: setDiff.of(computeDiff(state)) }).state;
    expect(state.field(diffField).peek).toBeNull();
    expect(peekDecosList(state.field(diffField).peekDecos)).toEqual([]);
  });

  it('clears markers and peek when gitBase becomes null', () => {
    let state = createDiffState('a\nB\nc', 'a\nb\nc');
    state = state.update({
      effects: setPeek.of({
        index: 0,
        trackedFrom: state.doc.line(2).from,
        trackedTo: state.doc.line(2).to,
      }),
    }).state;
    expect(state.field(diffField).hunks).toHaveLength(1);

    state = state.update({ effects: setBase.of(null) }).state;
    const diff = state.field(diffField);
    expect(diff.doc).toBeNull();
    expect(diff.hunks).toEqual([]);
    expect(diff.peek).toBeNull();
    expect(diff.markers.size).toBe(0);
    expect(peekDecosList(diff.peekDecos)).toEqual([]);
  });

  it('reverts only the peeked hunk and refuses in read-only mode', () => {
    const readOnlyComp = new Compartment();
    let state = createDiffState('ONE\ntwo\nTHREE', 'one\ntwo\nthree', [
      readOnlyComp.of(EditorState.readOnly.of(false)),
    ]);
    state = state.update({
      effects: setPeek.of({
        index: 0,
        trackedFrom: state.doc.line(1).from,
        trackedTo: state.doc.line(1).to,
      }),
    }).state;

    // Switching to read-only updates the widget and disables revertPeekSpec
    state = state.update({
      effects: readOnlyComp.reconfigure(EditorState.readOnly.of(true)),
    }).state;
    expect(peekDecosList(state.field(diffField).peekDecos)[0]?.readOnly).toBe(true);
    expect(revertPeekSpec(state)).toBeNull();

    // Switching back enables revertPeekSpec and reverts only hunk 0
    state = state.update({
      effects: readOnlyComp.reconfigure(EditorState.readOnly.of(false)),
    }).state;
    expect(peekDecosList(state.field(diffField).peekDecos)[0]?.readOnly).toBe(false);
    const spec = revertPeekSpec(state);
    expect(spec).not.toBeNull();
    state = state.update(spec!).state;
    expect(state.doc.toString()).toBe('one\ntwo\nTHREE');
    expect(state.field(diffField).peek).toBeNull();
  });
});
