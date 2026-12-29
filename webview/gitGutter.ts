// Interactive change bars at the left of the editor for a file under Git: green for added lines,
// blue for changed ones and a red mark where lines were removed, as in VS Code's own editor.
// Clicking a bar opens an inline peek diff with one-click revert and next/previous navigation.

import {
  RangeSet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  ViewPlugin,
  WidgetType,
  gutter,
  keymap,
  type ViewUpdate,
} from '@codemirror/view';
import {
  diffHunks,
  findHunkAtLines,
  findNextHunkIndex,
  hunkLineRange,
  inlineDiffSpan,
  revertHunkEdit,
  type DiffHunk,
} from '../src/lineDiff';
import { l10n } from './l10n';
import { engage } from './livePreview/reveal';
import { normalizeLineEndings } from './sync';

const MAX_PEEK_LINES = 200;

class ChangeMarker extends GutterMarker {
  constructor(readonly elementClass: string) {
    super();
  }
  eq(other: ChangeMarker): boolean {
    return other.elementClass === this.elementClass;
  }
}

const added = new ChangeMarker('cm-git-added');
const modified = new ChangeMarker('cm-git-modified');
const deletedAbove = new ChangeMarker('cm-git-deleted-above');
const deletedBelow = new ChangeMarker('cm-git-deleted-below');

/** Tracks which hunk is currently peeked and where its lines sit in the document. */
export interface PeekState {
  index: number;
  trackedFrom: number;
  trackedTo: number;
  /** Optional anchor outside a collapsed block widget when open in read-only mode. */
  snapPos?: number;
}

export interface DiffResult {
  doc: Text;
  hunks: DiffHunk[];
  markers: RangeSet<GutterMarker>;
}

export interface DiffState {
  doc: Text | null;
  hunks: DiffHunk[];
  markers: RangeSet<GutterMarker>;
  peek: PeekState | null;
  peekDecos: DecorationSet;
}

/** The committed text, or null if the file is not in Git. */
export const setBase = StateEffect.define<string | null>();
export const setDiff = StateEffect.define<DiffResult>();
export const setPeek = StateEffect.define<PeekState | null>();

export const baseField = StateField.define<string[] | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setBase)) {
        return effect.value === null ? null : normalizeLineEndings(effect.value).split('\n');
      }
    }
    return value;
  },
});

const svg = (paths: string) =>
  `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const PEEK_ICONS = {
  prev: svg('<path d="M8 12.5V3.5M4.5 7L8 3.5 11.5 7"/>'),
  next: svg('<path d="M8 3.5v9M4.5 9L8 12.5 11.5 9"/>'),
  revert: svg('<path d="M3 5.5h6.5a3.5 3.5 0 0 1 0 7H6"/><path d="M5.5 3L3 5.5 5.5 8"/>'),
  close: svg('<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>'),
};

function kindLabel(kind: DiffHunk['kind']): string {
  if (kind === 'added') return l10n.t('Added');
  if (kind === 'deleted') return l10n.t('Deleted');
  return l10n.t('Modified');
}

function appendDiffLine(
  parent: HTMLElement,
  kind: 'del' | 'ins',
  text: string,
  hlStart?: number,
  hlEnd?: number,
): void {
  const row = document.createElement('div');
  row.className = `cm-git-diff-line cm-git-diff-${kind}`;
  const sign = document.createElement('span');
  sign.className = 'cm-git-diff-sign';
  sign.setAttribute('aria-hidden', 'true');
  sign.textContent = kind === 'del' ? '-' : '+';

  const body = document.createElement('span');
  body.className = 'cm-git-diff-text';
  if (hlStart !== undefined && hlEnd !== undefined && hlEnd > hlStart) {
    if (hlStart > 0) body.append(document.createTextNode(text.slice(0, hlStart)));
    const hl = document.createElement('span');
    hl.className = kind === 'del' ? 'cm-git-diff-del-hl' : 'cm-git-diff-ins-hl';
    hl.textContent = text.slice(hlStart, hlEnd);
    body.append(hl);
    if (hlEnd < text.length) body.append(document.createTextNode(text.slice(hlEnd)));
  } else {
    body.textContent = text || '\u00a0';
  }
  row.append(sign, body);
  parent.append(row);
}

function makePeekButton(
  label: string,
  iconHtml: string,
  onClick: () => void,
  disabled = false,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'cm-git-peek-btn';
  // Icons are fixed markup defined above, never document content.
  button.innerHTML = iconHtml;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.disabled = disabled;
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

class GitPeekWidget extends WidgetType {
  constructor(
    readonly index: number,
    readonly total: number,
    readonly readOnly: boolean,
    readonly hunk: DiffHunk,
    readonly oldLines: readonly string[],
    readonly newLines: readonly string[],
  ) {
    super();
  }

  eq(other: GitPeekWidget): boolean {
    if (
      this.index !== other.index ||
      this.total !== other.total ||
      this.readOnly !== other.readOnly ||
      this.hunk.kind !== other.hunk.kind ||
      this.hunk.oldFrom !== other.hunk.oldFrom ||
      this.hunk.oldTo !== other.hunk.oldTo ||
      this.hunk.newFrom !== other.hunk.newFrom ||
      this.hunk.newTo !== other.hunk.newTo ||
      this.oldLines.length !== other.oldLines.length ||
      this.newLines.length !== other.newLines.length
    ) {
      return false;
    }
    for (let i = 0; i < this.oldLines.length; i++) {
      if (this.oldLines[i] !== other.oldLines[i]) return false;
    }
    for (let i = 0; i < this.newLines.length; i++) {
      if (this.newLines[i] !== other.newLines[i]) return false;
    }
    return true;
  }

  ignoreEvent(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const root = document.createElement('div');
    root.className = `cm-git-peek cm-git-peek-${this.hunk.kind}`;
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', l10n.t('Git diff'));
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closePeek(view);
        view.focus();
      }
    });

    const header = document.createElement('div');
    header.className = 'cm-git-peek-header';

    const title = document.createElement('div');
    title.className = 'cm-git-peek-title';
    const badge = document.createElement('span');
    badge.className = 'cm-git-peek-kind';
    badge.textContent = kindLabel(this.hunk.kind);
    const meta = document.createElement('span');
    meta.className = 'cm-git-peek-meta';
    meta.textContent = l10n.t('{0} of {1}', this.index + 1, this.total);
    title.append(badge, meta);

    const actions = document.createElement('div');
    actions.className = 'cm-git-peek-actions';
    actions.append(
      makePeekButton(
        l10n.t('Previous Change'),
        PEEK_ICONS.prev,
        () => navigateChange(view, 'previous'),
        this.total <= 1,
      ),
      makePeekButton(
        l10n.t('Next Change'),
        PEEK_ICONS.next,
        () => navigateChange(view, 'next'),
        this.total <= 1,
      ),
    );
    if (!this.readOnly) {
      actions.append(
        makePeekButton(l10n.t('Revert Change'), PEEK_ICONS.revert, () => revertPeekHunk(view)),
      );
    }
    actions.append(
      makePeekButton(l10n.t('Close'), PEEK_ICONS.close, () => {
        closePeek(view);
        view.focus();
      }),
    );

    header.append(title, actions);
    root.append(header);

    const body = document.createElement('div');
    body.className = 'cm-git-peek-body';

    let oldLimit = this.oldLines.length;
    let newLimit = this.newLines.length;
    const totalLines = oldLimit + newLimit;
    if (totalLines > MAX_PEEK_LINES) {
      const half = Math.floor(MAX_PEEK_LINES / 2);
      if (oldLimit > half && newLimit > half) {
        oldLimit = half;
        newLimit = MAX_PEEK_LINES - half;
      } else if (oldLimit > newLimit) {
        oldLimit = MAX_PEEK_LINES - newLimit;
      } else {
        newLimit = MAX_PEEK_LINES - oldLimit;
      }
    }

    const pairInline =
      this.hunk.kind === 'modified' && this.oldLines.length === this.newLines.length;
    const spans = pairInline
      ? Array.from({ length: Math.min(oldLimit, newLimit) }, (_, i) =>
          inlineDiffSpan(this.oldLines[i], this.newLines[i]),
        )
      : undefined;

    for (let i = 0; i < oldLimit; i++) {
      const span = spans?.[i];
      appendDiffLine(body, 'del', this.oldLines[i], span?.prefix, span?.oldEnd);
    }
    for (let i = 0; i < newLimit; i++) {
      const span = spans?.[i];
      appendDiffLine(body, 'ins', this.newLines[i], span?.prefix, span?.newEnd);
    }

    const omitted = totalLines - (oldLimit + newLimit);
    if (omitted > 0) {
      const more = document.createElement('div');
      more.className = 'cm-git-peek-more';
      more.textContent = l10n.t('… and {0} more lines', omitted);
      body.append(more);
    }

    root.append(body);
    return root;
  }
}

/** Computes diff hunks and gutter markers for `state` against `baseField`. */
export function computeDiff(state: EditorState): DiffResult {
  const base = state.field(baseField);
  if (!base) {
    return { doc: state.doc, hunks: [], markers: RangeSet.empty };
  }
  const { doc } = state;
  const lines: string[] = [];
  for (const line of doc.iterLines()) lines.push(line);
  const hunks = diffHunks(base, lines);
  const ranges: Range<GutterMarker>[] = [];
  for (const hunk of hunks) {
    if (hunk.kind === 'deleted') {
      // Between line `newFrom` and the next one: marked on the line below, or the last line's bottom.
      if (hunk.newFrom < doc.lines) {
        ranges.push(deletedAbove.range(doc.line(hunk.newFrom + 1).from));
      } else {
        ranges.push(deletedBelow.range(doc.line(doc.lines).from));
      }
      continue;
    }
    const marker = hunk.kind === 'added' ? added : modified;
    for (let n = hunk.newFrom + 1; n <= hunk.newTo; n++)
      ranges.push(marker.range(doc.line(n).from));
  }
  return { doc, hunks, markers: RangeSet.of(ranges, true) };
}

function buildPeekDecorations(
  state: EditorState,
  base: readonly string[] | null,
  hunks: readonly DiffHunk[],
  peek: PeekState | null,
): DecorationSet {
  if (!peek || !base || peek.index < 0 || peek.index >= hunks.length) {
    return Decoration.none;
  }
  const hunk = hunks[peek.index];
  const { doc } = state;
  const oldSlice = base.slice(hunk.oldFrom, hunk.oldTo);
  const newSlice: string[] = [];
  if (hunk.kind !== 'deleted') {
    const last = Math.min(hunk.newTo, doc.lines);
    for (let n = hunk.newFrom + 1; n <= last; n++) {
      newSlice.push(doc.line(n).text);
    }
  }
  let pos: number;
  let side: number;
  if (hunk.kind === 'deleted') {
    if (hunk.newFrom < doc.lines) {
      pos = doc.line(hunk.newFrom + 1).from;
      side = -1;
    } else {
      pos = doc.line(doc.lines).to;
      side = 1;
    }
  } else {
    pos = doc.line(Math.min(Math.max(hunk.newTo, 1), doc.lines)).to;
    side = 1;
  }
  if (state.readOnly && peek.snapPos !== undefined) {
    pos = Math.min(Math.max(peek.snapPos, 0), doc.length);
  }
  const widget = new GitPeekWidget(
    peek.index,
    hunks.length,
    state.readOnly,
    hunk,
    oldSlice,
    newSlice,
  );
  return Decoration.set([Decoration.widget({ widget, block: true, side }).range(pos)]);
}

const EMPTY_DIFF: DiffState = {
  doc: null,
  hunks: [],
  markers: RangeSet.empty,
  peek: null,
  peekDecos: Decoration.none,
};

export const diffField = StateField.define<DiffState>({
  create: () => EMPTY_DIFF,
  update(value, tr) {
    let next = value;
    for (const effect of tr.effects) {
      if (effect.is(setBase)) {
        if (effect.value === null) return EMPTY_DIFF;
        // Mark cached doc stale so the compare plugin or ensureFreshDiff recomputes.
        next = { ...next, doc: null };
      }
    }

    let markers = next.markers;
    let peek = next.peek;
    let peekDecos = next.peekDecos;

    if (tr.docChanged) {
      markers = markers.map(tr.changes);
      peekDecos = peekDecos.map(tr.changes);
      if (peek) {
        peek = {
          index: peek.index,
          trackedFrom: tr.changes.mapPos(peek.trackedFrom, -1),
          trackedTo: tr.changes.mapPos(peek.trackedTo, 1),
        };
      }
      next = { ...next, markers, peek, peekDecos };
    }

    const base = tr.state.field(baseField, false) ?? null;
    const { doc } = tr.state;

    for (const effect of tr.effects) {
      if (effect.is(setDiff)) {
        const { doc: diffDoc, hunks, markers: nextMarkers } = effect.value;
        let nextPeek: PeekState | null = null;
        if (peek) {
          const fromLine = doc.lineAt(Math.min(peek.trackedFrom, doc.length)).number - 1;
          const toLine = doc.lineAt(Math.min(peek.trackedTo, doc.length)).number - 1;
          const matched = findHunkAtLines(hunks, doc.lines, fromLine, toLine);
          if (matched !== null) {
            const range = hunkLineRange(hunks[matched], doc.lines);
            nextPeek = {
              index: matched,
              trackedFrom: doc.line(range.start + 1).from,
              trackedTo: doc.line(range.end + 1).to,
            };
          }
        }
        peek = nextPeek;
        peekDecos = buildPeekDecorations(tr.state, base, hunks, peek);
        next = { doc: diffDoc, hunks, markers: nextMarkers, peek, peekDecos };
      } else if (effect.is(setPeek)) {
        peek = effect.value;
        peekDecos = buildPeekDecorations(tr.state, base, next.hunks, peek);
        next = { ...next, peek, peekDecos };
      }
    }

    if (tr.startState.readOnly !== tr.state.readOnly && next.peek) {
      const cleaned = tr.state.readOnly
        ? next.peek
        : {
            index: next.peek.index,
            trackedFrom: next.peek.trackedFrom,
            trackedTo: next.peek.trackedTo,
          };
      next = {
        ...next,
        peek: cleaned,
        peekDecos: buildPeekDecorations(tr.state, base, next.hunks, cleaned),
      };
    }

    return next;
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.peekDecos),
});

function ensureFreshDiff(view: EditorView): void {
  const base = view.state.field(baseField, false);
  if (base === null || base === undefined) return;
  const diff = view.state.field(diffField);
  if (diff.doc !== view.state.doc) {
    view.dispatch({ effects: setDiff.of(computeDiff(view.state)) });
  }
}

/** Opens the inline Git diff peek widget for hunk `index`. */
export function openPeekAtHunk(view: EditorView, index: number): boolean {
  ensureFreshDiff(view);
  const { hunks } = view.state.field(diffField);
  if (index < 0 || index >= hunks.length) return false;
  const hunk = hunks[index];
  const { doc } = view.state;
  const range = hunkLineRange(hunk, doc.lines);
  const trackedFrom = doc.line(range.start + 1).from;
  const trackedTo = doc.line(range.end + 1).to;
  if (!view.state.readOnly) {
    view.dispatch({
      selection: { anchor: trackedFrom },
      effects: [
        engage.of(null),
        setPeek.of({ index, trackedFrom, trackedTo }),
        EditorView.scrollIntoView(trackedFrom, { y: 'center' }),
      ],
    });
    view.focus();
    return true;
  }
  const rawAnchorPos =
    hunk.kind === 'deleted' && hunk.newFrom < doc.lines
      ? doc.line(hunk.newFrom + 1).from
      : trackedTo;
  const block = view.lineBlockAt(rawAnchorPos);
  const snapPos =
    block.from < rawAnchorPos && rawAnchorPos < block.to
      ? hunk.kind === 'deleted'
        ? block.from
        : block.to
      : undefined;
  view.dispatch({
    effects: [
      setPeek.of({ index, trackedFrom, trackedTo, snapPos }),
      EditorView.scrollIntoView(snapPos ?? rawAnchorPos, { y: 'center' }),
    ],
  });
  return true;
}

/** Closes the inline Git diff peek widget if open; returns false otherwise. */
export function closePeek(view: EditorView): boolean {
  const diff = view.state.field(diffField, false);
  if (!diff?.peek) return false;
  view.dispatch({ effects: setPeek.of(null) });
  return true;
}

/** Moves the inline Git diff peek widget to the next or previous change. */
export function navigateChange(view: EditorView, direction: 'next' | 'previous'): boolean {
  ensureFreshDiff(view);
  const { doc } = view.state;
  const { hunks, peek } = view.state.field(diffField);
  if (hunks.length === 0) return false;
  const cursorLine =
    view.state.readOnly && peek && peek.index < hunks.length
      ? hunkLineRange(hunks[peek.index], doc.lines).start
      : doc.lineAt(view.state.selection.main.head).number - 1;
  const nextIndex = findNextHunkIndex(hunks, doc.lines, cursorLine, peek?.index ?? null, direction);
  if (nextIndex === null) return false;
  return openPeekAtHunk(view, nextIndex);
}

/** Produces the transaction spec that reverts the currently peeked hunk, or null if unavailable. */
export function revertPeekSpec(state: EditorState): TransactionSpec | null {
  if (state.readOnly) return null;
  const base = state.field(baseField, false);
  const diff = state.field(diffField, false);
  if (!base || !diff?.peek) return null;
  const hunk = diff.hunks[diff.peek.index];
  if (!hunk) return null;
  return {
    changes: revertHunkEdit(state.doc, base, hunk),
    effects: setPeek.of(null),
    userEvent: 'input',
  };
}

/** Reverts the currently peeked Git hunk back to its staged text. */
export function revertPeekHunk(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  ensureFreshDiff(view);
  const spec = revertPeekSpec(view.state);
  if (!spec) return false;
  view.dispatch(spec);
  ensureFreshDiff(view);
  view.focus();
  return true;
}

const COMPARE_DELAY_MS = 250;

const compare = ViewPlugin.fromClass(
  class {
    timer: ReturnType<typeof setTimeout> | undefined;
    constructor(readonly view: EditorView) {}
    update(update: ViewUpdate) {
      const baseChanged = update.transactions.some((tr) => tr.effects.some((e) => e.is(setBase)));
      const diffComputed = update.transactions.some((tr) => tr.effects.some((e) => e.is(setDiff)));
      if (diffComputed && !baseChanged && !update.docChanged) {
        clearTimeout(this.timer);
      }
      if (baseChanged) {
        this.run(0);
      } else if (update.docChanged) {
        this.run(COMPARE_DELAY_MS);
      }
    }
    run(delay: number) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        const diff = this.view.state.field(diffField, false);
        if (diff && diff.doc === this.view.state.doc) return;
        this.view.dispatch({ effects: setDiff.of(computeDiff(this.view.state)) });
      }, delay);
    }
    destroy() {
      clearTimeout(this.timer);
    }
  },
);

const deletedColor = 'var(--vscode-editorGutter-deletedBackground, #f14c4c)';
const gitTheme = EditorView.theme({
  // CodeMirror's default gutter background (light grey) and border would show as a white strip.
  '.cm-gutters': { backgroundColor: 'transparent', border: 'none', color: 'inherit' },
  '.cm-git-gutter': { width: '10px', marginRight: '2px' },
  '.cm-git-gutter .cm-gutterElement': {
    width: '100%',
    padding: '0 3px',
    boxSizing: 'border-box',
    backgroundClip: 'content-box',
    backgroundOrigin: 'content-box',
  },
  '.cm-git-gutter .cm-gutterElement:is(.cm-git-added, .cm-git-modified, .cm-git-deleted-above, .cm-git-deleted-below)':
    {
      cursor: 'pointer',
    },
  '.cm-git-gutter .cm-gutterElement:is(.cm-git-added, .cm-git-modified, .cm-git-deleted-above, .cm-git-deleted-below):hover':
    {
      padding: '0 2px',
    },
  '.cm-git-added': { backgroundColor: 'var(--vscode-editorGutter-addedBackground, #2ea043)' },
  '.cm-git-modified': { backgroundColor: 'var(--vscode-editorGutter-modifiedBackground, #0078d4)' },
  '.cm-git-deleted-above': {
    backgroundImage: `linear-gradient(${deletedColor}, ${deletedColor})`,
    backgroundSize: '100% 3px',
    backgroundRepeat: 'no-repeat',
    backgroundPosition: 'top',
  },
  '.cm-git-deleted-below': {
    backgroundImage: `linear-gradient(${deletedColor}, ${deletedColor})`,
    backgroundSize: '100% 3px',
    backgroundRepeat: 'no-repeat',
    backgroundPosition: 'bottom',
  },
  '.cm-git-deleted-above.cm-git-deleted-below': {
    backgroundImage: `linear-gradient(${deletedColor}, ${deletedColor}), linear-gradient(${deletedColor}, ${deletedColor})`,
    backgroundSize: '100% 3px, 100% 3px',
    backgroundRepeat: 'no-repeat, no-repeat',
    backgroundPosition: 'top, bottom',
  },

  '.cm-git-peek': {
    '--md-peek-accent':
      'var(--vscode-peekView-border, var(--vscode-editorGutter-modifiedBackground, #0078d4))',
    margin: '4px 24px 6px',
    border:
      '1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border, var(--md-peek-accent)))',
    borderTop: '2px solid var(--md-peek-accent)',
    borderLeft: '3px solid var(--md-peek-accent)',
    borderRadius: '4px',
    backgroundColor:
      'var(--vscode-peekViewEditor-background, var(--vscode-editorWidget-background, var(--vscode-editor-background)))',
    color: 'var(--vscode-editor-foreground)',
    fontFamily: 'var(--vscode-font-family)',
    whiteSpace: 'normal',
    overflow: 'hidden',
  },
  '.cm-git-peek-added': {
    '--md-peek-accent': 'var(--vscode-editorGutter-addedBackground, #2ea043)',
  },
  '.cm-git-peek-modified': {
    '--md-peek-accent': 'var(--vscode-editorGutter-modifiedBackground, #0078d4)',
  },
  '.cm-git-peek-deleted': {
    '--md-peek-accent': 'var(--vscode-editorGutter-deletedBackground, #f14c4c)',
  },
  '.cm-git-peek-header': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    padding: '3px 8px',
    backgroundColor:
      'var(--vscode-peekViewTitle-background, var(--vscode-editorWidget-background, var(--vscode-editor-background)))',
    borderBottom:
      '1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border, rgba(128, 128, 128, 0.25)))',
    fontSize: '12px',
  },
  '.cm-git-peek-title': {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    minWidth: '0',
  },
  '.cm-git-peek-kind': {
    fontWeight: '600',
    color: 'var(--vscode-peekViewTitleLabel-foreground, var(--vscode-foreground))',
  },
  '.cm-git-peek-meta': {
    color: 'var(--vscode-peekViewTitleDescription-foreground, var(--vscode-descriptionForeground))',
    fontSize: '11px',
  },
  '.cm-git-peek-actions': {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
  },
  '.cm-git-peek-btn': {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '22px',
    height: '22px',
    padding: '0',
    border: 'none',
    borderRadius: '3px',
    background: 'transparent',
    color: 'var(--vscode-foreground)',
    cursor: 'pointer',
  },
  '.cm-git-peek-btn:hover:not(:disabled)': {
    backgroundColor: 'var(--vscode-toolbar-hoverBackground, var(--vscode-list-hoverBackground))',
  },
  '.cm-git-peek-btn:disabled': {
    opacity: '0.4',
    cursor: 'default',
  },
  '.cm-git-peek-btn:focus-visible': {
    outline: '1px solid var(--vscode-focusBorder)',
    outlineOffset: '-1px',
  },
  '.cm-git-peek-body': {
    fontFamily: 'var(--vscode-editor-font-family, monospace)',
    fontSize: '0.9em',
    lineHeight: '1.45',
    maxHeight: '280px',
    overflow: 'auto',
    padding: '2px 0',
  },
  '.cm-git-diff-line': {
    display: 'flex',
    alignItems: 'baseline',
    padding: '0 8px 0 4px',
  },
  '.cm-git-diff-del': {
    backgroundColor: 'var(--vscode-diffEditor-removedLineBackground, rgba(255, 0, 0, 0.14))',
  },
  '.cm-git-diff-ins': {
    backgroundColor: 'var(--vscode-diffEditor-insertedLineBackground, rgba(155, 185, 85, 0.18))',
  },
  '.cm-git-diff-del-hl': {
    backgroundColor: 'var(--vscode-diffEditor-removedTextBackground, rgba(255, 0, 0, 0.32))',
    borderRadius: '2px',
  },
  '.cm-git-diff-ins-hl': {
    backgroundColor: 'var(--vscode-diffEditor-insertedTextBackground, rgba(155, 185, 85, 0.35))',
    borderRadius: '2px',
  },
  '.cm-git-diff-sign': {
    width: '18px',
    textAlign: 'center',
    flexShrink: '0',
    userSelect: 'none',
    color: 'var(--vscode-descriptionForeground)',
  },
  '.cm-git-diff-text': {
    flex: '1',
    minWidth: '0',
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  '.cm-git-peek-more': {
    padding: '4px 10px',
    fontFamily: 'var(--vscode-font-family)',
    fontSize: '11px',
    fontStyle: 'italic',
    color: 'var(--vscode-descriptionForeground)',
  },
});

export function gitGutter(): Extension {
  return [
    baseField,
    diffField,
    compare,
    gutter({
      class: 'cm-git-gutter',
      markers: (view) => view.state.field(diffField).markers,
      widgetMarker(view, widget, block) {
        if (widget instanceof GitPeekWidget || block.from === block.to) return null;
        const { hunks } = view.state.field(diffField);
        if (hunks.length === 0) return null;
        const { doc } = view.state;
        const fromLine = doc.lineAt(block.from).number - 1;
        const toLine = doc.lineAt(block.to).number - 1;
        let marker: ChangeMarker | null = null;
        for (const hunk of hunks) {
          const range = hunkLineRange(hunk, doc.lines);
          if (range.start <= toLine && range.end >= fromLine) {
            if (hunk.kind === 'modified') return modified;
            if (hunk.kind === 'added') marker ??= added;
            else marker ??= hunk.newFrom >= doc.lines ? deletedBelow : deletedAbove;
          }
        }
        return marker;
      },
      lineMarkerChange: (update) =>
        update.startState.field(diffField).hunks !== update.state.field(diffField).hunks,
      domEventHandlers: {
        mousedown(view, line, event) {
          if (!(event instanceof MouseEvent) || event.button !== 0) return false;
          const target = event.target;
          const gutterEl = target instanceof Element ? target.closest('.cm-gutterElement') : null;
          if (!gutterEl) return false;
          ensureFreshDiff(view);
          const { doc } = view.state;
          const diff = view.state.field(diffField);
          if (diff.hunks.length === 0) return false;
          const fromLine = doc.lineAt(line.from).number - 1;
          const toLine = doc.lineAt(line.to).number - 1;
          const rect = gutterEl.getBoundingClientRect();
          const preferBottom = event.clientY > (rect.top + rect.bottom) / 2;
          const hunkIndex = findHunkAtLines(diff.hunks, doc.lines, fromLine, toLine, preferBottom);
          if (hunkIndex === null) return false;
          if (diff.peek?.index === hunkIndex) {
            closePeek(view);
          } else {
            openPeekAtHunk(view, hunkIndex);
          }
          return true;
        },
      },
    }),
    keymap.of([{ key: 'Escape', run: closePeek }]),
    gitTheme,
  ];
}

/** Gives the editor the committed text of its file, or null if the file is not in Git. */
export function setGitBase(view: EditorView, text: string | null): void {
  view.dispatch({ effects: setBase.of(text) });
}
