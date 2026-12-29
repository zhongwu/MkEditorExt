// The DOM for the block live preview widgets (see blocks.ts). Clicking a widget places the cursor
// in its source, which shows the source instead; only the checkbox handles clicks itself.

import { syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { EditorView, WidgetType } from '@codemirror/view';
import { l10n } from '../l10n';
import type { Span, TableData } from './blocks';
import { loadKatex } from './lazy';
import { listColumn } from './listLayout';
import {
  cellChange,
  cellRanges,
  deleteColumnAt,
  deleteRowAt,
  insertColumnAt,
  insertRowAt,
  insertRowChange,
  nextBox,
} from './tableEdit';

/**
 * Clicking a widget puts the cursor at the start of its source, which shows the source instead.
 * (CodeMirror ignores events inside widgets, so this does it explicitly.)
 */
export function revealOnMouseDown(element: HTMLElement, view: EditorView): HTMLElement {
  element.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    revealSource(element, view);
  });
  return element;
}

export function revealSource(element: HTMLElement, view: EditorView): void {
  view.dispatch({ selection: { anchor: view.posAtDOM(element) } });
  view.focus();
}

function renderSpans(spans: readonly Span[], parent: HTMLElement, view?: EditorView): void {
  for (const span of spans) {
    if (span.type === 'text') {
      parent.append(span.text);
      continue;
    }
    if (span.type === 'math') {
      const math = document.createElement('span');
      math.className = 'cm-md-math';
      math.textContent = span.tex;
      loadKatex()
        .then((katex) => {
          math.textContent = '';
          katex.render(span.tex, math, { displayMode: false });
        })
        .catch(() => math.classList.add('cm-md-math-error'))
        .finally(() => view?.requestMeasure());
      parent.append(math);
      continue;
    }
    if (span.type === 'task') {
      const box = document.createElement('span');
      const modifier = {
        open: '',
        done: ' cm-md-checkbox-checked',
        crossed: ' cm-md-checkbox-crossed',
      };
      box.className = 'cm-md-checkbox' + modifier[span.state];
      box.setAttribute('role', 'checkbox');
      box.setAttribute('aria-checked', String(span.state === 'done'));
      box.setAttribute(
        'aria-label',
        span.state === 'crossed' ? l10n.t('Task (crossed out)') : l10n.t('Task'),
      );
      box.dataset.at = String(span.at);
      box.dataset.length = String(span.length);
      parent.append(box);
      continue;
    }
    const tag = { em: 'em', strong: 'strong', del: 'del', code: 'code', link: 'span' }[span.type];
    const el = document.createElement(tag);
    if (span.type === 'link') {
      // Not an <a href>: a navigating link inside the webview would leave the editor.
      el.className = 'cm-md-link';
      el.title = span.href;
      el.dataset.href = span.href;
    }
    renderSpans(span.children, el, view);
    parent.append(el);
  }
}

export class HrWidget extends WidgetType {
  constructor(readonly indent = 0) {
    super();
  }
  eq(other: HrWidget): boolean {
    return this.indent === other.indent;
  }
  toDOM(view: EditorView): HTMLElement {
    const hr = document.createElement('div');
    hr.className = 'cm-md-hr';
    indentBy(hr, this.indent);
    hr.setAttribute('role', 'separator');
    return revealOnMouseDown(hr, view);
  }
}

export class FrontMatterWidget extends WidgetType {
  constructor(readonly entries: readonly [string, string][]) {
    super();
  }
  eq(other: FrontMatterWidget): boolean {
    return JSON.stringify(this.entries) === JSON.stringify(other.entries);
  }
  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('div');
    box.className = 'cm-md-frontmatter';
    box.setAttribute('role', 'group');
    box.setAttribute(
      'aria-label',
      l10n.t('Front matter: {0}', this.entries.map(([key]) => key).join(', ') || l10n.t('empty')),
    );
    const title = document.createElement('div');
    title.className = 'cm-md-frontmatter-title';
    title.textContent = l10n.t('Front matter');
    box.append(title);
    for (const [key, value] of this.entries) {
      const row = document.createElement('div');
      const k = document.createElement('span');
      k.className = 'cm-md-frontmatter-key';
      k.textContent = key;
      row.append(k, value);
      box.append(row);
    }
    return revealOnMouseDown(box, view);
  }
}

/** Where to continue editing after a cell edit has redrawn its table (Tab to the next cell). */
/**
 * Types `text` at the caret of the table cell being edited, if there is one (the toolbar's task
 * buttons use this to put `☐` or `☑` in a cell). Returns false when no cell is being edited.
 */
export function insertInEditedCell(text: string): boolean {
  const td = document.querySelector<HTMLElement>('.cm-md-table [data-editing]');
  if (!td) return false;
  td.focus();
  const selection = window.getSelection();
  if (!selection) return false;
  if (!selection.rangeCount || !td.contains(selection.getRangeAt(0).commonAncestorContainer)) {
    selection.selectAllChildren(td);
    selection.collapseToEnd();
  }
  const range = selection.getRangeAt(0);
  range.deleteContents();
  // A space on each side, so the box is not stuck to the words next to it (a space at the end
  // of the cell is dropped when the edit is saved).
  const before = document.createRange();
  before.selectNodeContents(td);
  before.setEnd(range.startContainer, range.startOffset);
  const spaced = (before.toString() && !/\s$/.test(before.toString()) ? ' ' : '') + text + ' ';
  const node = document.createTextNode(spaced);
  range.insertNode(node);
  range.setStartAfter(node);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
  return true;
}

/**
 * Types `box` into the table cell that has the cursor, when a table is shown as source: the cursor
 * is in the table's text, not in a cell being edited. A cursor outside every cell (before the
 * first `|`, say) puts the box in the next cell. Returns false when the cursor is not in a table
 * row of cells, or the row is the `| --- |` line.
 */
export function insertBoxAtCursor(view: EditorView, box: string): boolean {
  const { state } = view;
  const { from: selFrom, to: selTo, head } = state.selection.main;
  // At the very start or end of a table the cursor touches the block next to it as well.
  const inTable = ([1, -1] as const).some((side) => {
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(head, side);
    while (node && node.name !== 'Table') node = node.parent;
    return node !== null;
  });
  if (!inTable) return false;
  const line = state.doc.lineAt(head);
  if (/^[\s|:-]*$/.test(line.text)) return false;
  const cells = cellRanges(line.from, line.text);
  const cell =
    cells.find((c) => head >= c.from && head <= c.to) ?? cells.find((c) => c.from >= head);
  if (!cell) return false;
  const inside = selFrom >= cell.from && selTo <= cell.to;
  const lead = /^\s*/.exec(state.sliceDoc(cell.from, cell.to))![0].length;
  const from = inside ? selFrom : cell.from + lead;
  const to = inside ? selTo : from;
  const before = state.sliceDoc(cell.from, from);
  const after = state.sliceDoc(to, cell.to);
  const insert =
    (before.trim() && !/\s$/.test(before) ? ' ' : '') + box + (after.trim() ? ' ' : '');
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    userEvent: 'input.type',
  });
  view.focus();
  return true;
}

/** Moves a block in a list item, `depth` levels deep, in to sit under the item's text. */
export function indentBy(el: HTMLElement, depth: number): void {
  if (depth > 0) el.style.marginLeft = `${listColumn(depth)}px`;
}

let resume: { pos: number; row: number; col: number } | undefined;

/**
 * A table. Clicking a cell edits that cell's text in place: while editing, the cell shows its
 * Markdown source, and leaving it (Enter, Tab, or clicking elsewhere) replaces just that cell in
 * the document (tableEdit.ts). Escape cancels. Shift+click shows the whole table's source.
 */
export class TableWidget extends WidgetType {
  constructor(
    readonly data: TableData,
    readonly indent = 0,
  ) {
    super();
  }
  eq(other: TableWidget): boolean {
    return this.indent === other.indent && JSON.stringify(this.data) === JSON.stringify(other.data);
  }
  ignoreEvent(): boolean {
    return true;
  }
  toDOM(view: EditorView): HTMLElement {
    const data = this.data;
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-table-wrap';
    indentBy(wrap, this.indent);
    const table = document.createElement('table');
    table.className = 'cm-md-table';
    table.setAttribute(
      'aria-label',
      l10n.t('Table, {0} columns, {1} rows', data.header.length, data.rows.length + 1),
    );
    wrap.append(table);
    // Row 0 is the header; the cells of each row, for moving between them.
    const grid: HTMLTableCellElement[][] = [];
    const addRow = (parent: HTMLElement, cells: Span[][], tag: 'th' | 'td', row: number) => {
      const tr = document.createElement('tr');
      const line: HTMLTableCellElement[] = [];
      cells.forEach((cell, col) => {
        const td = document.createElement(tag);
        const align = data.align[col];
        if (align) td.style.textAlign = align;
        td.dataset.row = String(row);
        td.dataset.col = String(col);
        renderSpans(cell, td, view);
        tr.append(td);
        line.push(td);
      });
      grid.push(line);
      parent.append(tr);
    };
    const thead = document.createElement('thead');
    addRow(thead, data.header, 'th', 0);
    const tbody = document.createElement('tbody');
    data.rows.forEach((row, i) => addRow(tbody, row, 'td', i + 1));
    table.append(thead, tbody);

    const rangeOf = (row: number, col: number) => data.ranges[row]?.[col];

    type TableAction =
      | 'insertRowAbove'
      | 'insertRowBelow'
      | 'deleteRow'
      | 'insertColLeft'
      | 'insertColRight'
      | 'deleteCol';

    const edit = (td: HTMLTableCellElement): void => {
      const row = Number(td.dataset.row);
      const col = Number(td.dataset.col);
      const cell = rangeOf(row, col);
      if (!cell) return;
      // The cell ranges count from the start of the table, which moves when text above changes.
      const origin = view.posAtDOM(wrap);
      const range = { from: origin + cell.from, to: origin + cell.to };
      const original = view.state.doc.sliceString(range.from, range.to);
      const shown = [...td.childNodes];
      let finished = false;

      const bar = document.createElement('div');
      bar.className = 'cm-md-table-bar';
      const actionButtons: [TableAction, string, boolean][] = [
        ['insertRowAbove', l10n.t('Insert row above'), row === 0],
        ['insertRowBelow', l10n.t('Insert row below'), false],
        ['deleteRow', l10n.t('Delete row'), row === 0],
        ['insertColLeft', l10n.t('Insert column left'), false],
        ['insertColRight', l10n.t('Insert column right'), false],
        ['deleteCol', l10n.t('Delete column'), data.header.length <= 1],
      ];
      for (const [action, label, disabled] of actionButtons) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.disabled = disabled;
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => runAction(action));
        bar.append(button);
      }
      wrap.append(bar);
      view.requestMeasure();

      const restore = () => {
        td.removeAttribute('contenteditable');
        delete td.dataset.editing;
        td.replaceChildren(...shown);
        bar.remove();
        view.requestMeasure();
      };

      const runAction = (action: TableAction) => {
        if (finished || view.state.readOnly) return;
        const isDelete = action === 'deleteRow' || action === 'deleteCol';
        const cellEdit = isDelete ? null : cellChange(range, original, td.textContent ?? '');
        finished = true;
        td.removeEventListener('keydown', onKey);
        td.removeEventListener('focusout', onBlur);
        restore();

        const base = view.state;
        const tr1 = cellEdit ? base.update({ changes: cellEdit }) : null;
        const doc = tr1 ? tr1.state.doc : base.doc;
        const headerLine = doc.lineAt(origin);
        const delimLine = doc.line(headerLine.number + 1);
        const bodyLines = data.rows.map((_, i) => doc.line(headerLine.number + 2 + i));
        const rowLines = [headerLine, ...bodyLines];
        const allLines = [
          { from: headerLine.from, text: headerLine.text },
          { from: delimLine.from, text: delimLine.text, isDelimiter: true },
          ...bodyLines.map((l) => ({ from: l.from, text: l.text })),
        ];

        let structural: { from: number; to: number; insert?: string }[] | null = null;
        let nextCell: [number, number] = [row, col];
        switch (action) {
          case 'insertRowAbove': {
            const c = insertRowAt(
              { headerEnd: headerLine.to, delimiterEnd: delimLine.to, rowLines },
              row,
              'above',
              data.header.length,
            );
            if (c) {
              structural = [c];
              nextCell = [row, col];
            }
            break;
          }
          case 'insertRowBelow': {
            const c = insertRowAt(
              { headerEnd: headerLine.to, delimiterEnd: delimLine.to, rowLines },
              row,
              'below',
              data.header.length,
            );
            if (c) {
              structural = [c];
              nextCell = [row + 1, col];
            }
            break;
          }
          case 'deleteRow': {
            const c = deleteRowAt(rowLines, row);
            if (c) {
              structural = [c];
              nextCell = [row < data.rows.length ? row : row - 1, col];
            }
            break;
          }
          case 'insertColLeft': {
            const c = insertColumnAt(allLines, col, 'left');
            if (c) {
              structural = c;
              nextCell = [row, col];
            }
            break;
          }
          case 'insertColRight': {
            const c = insertColumnAt(allLines, col, 'right');
            if (c) {
              structural = c;
              nextCell = [row, col + 1];
            }
            break;
          }
          case 'deleteCol': {
            const c = deleteColumnAt(allLines, col);
            if (c) {
              structural = c;
              nextCell = [row, Math.min(col, data.header.length - 2)];
            }
            break;
          }
        }

        if (!structural) {
          if (tr1) {
            resume = { pos: origin, row, col };
            view.dispatch({ changes: tr1.changes, userEvent: 'input.type' });
          } else {
            edit(td);
          }
          return;
        }

        const nextState = tr1 ? tr1.state : base;
        const changes = tr1
          ? tr1.changes.compose(nextState.changes(structural))
          : base.changes(structural);
        resume = { pos: origin, row: nextCell[0], col: nextCell[1] };
        view.dispatch({ changes, userEvent: 'input.type' });
      };

      /** Ends the edit; `move` moves on to the previous (-1), next (1) or an explicit cell. */
      const finish = (save: boolean, move: -1 | 0 | 1 | [number, number]) => {
        if (finished) return;
        finished = true;
        td.removeEventListener('keydown', onKey);
        td.removeEventListener('focusout', onBlur);
        const change = save ? cellChange(range, original, td.textContent ?? '') : null;
        restore();
        let target: [number, number] | undefined;
        if (Array.isArray(move)) {
          target = move;
        } else if (move !== 0) {
          const flat = grid.flatMap((cells, r) => cells.map((_, c) => [r, c] as [number, number]));
          const at = flat.findIndex(([r, c]) => r === row && c === col);
          target = flat[at + move];
          if (!target && move === 1 && !view.state.readOnly) {
            // Tab in the last cell of the table: append a new row and start editing its first cell.
            const lastRowRanges = data.ranges[data.ranges.length - 1];
            const lastCellRange = lastRowRanges?.[lastRowRanges.length - 1];
            const line = lastCellRange
              ? view.state.doc.lineAt(origin + lastCellRange.to)
              : undefined;
            if (line) {
              const newRow = insertRowChange(line, data.header.length);
              const changes = change ? [change, newRow] : [newRow];
              resume = { pos: origin, row: row + 1, col: 0 };
              view.dispatch({ changes, userEvent: 'input.type' });
              return;
            }
          }
        }
        if (change) {
          // The edit redraws the table; the new widget picks up where this one left off.
          if (target) resume = { pos: origin, row: target[0], col: target[1] };
          view.dispatch({ changes: change, userEvent: 'input.type' });
        } else if (target) {
          edit(grid[target[0]][target[1]]);
        }
      };
      const onKey = (event: KeyboardEvent) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          finish(true, 0);
          view.focus();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          finish(false, 0);
          view.focus();
        } else if (event.key === 'Tab') {
          event.preventDefault();
          finish(true, event.shiftKey ? -1 : 1);
        } else if (event.key === 'ArrowUp' && row > 0 && rangeOf(row - 1, col)) {
          event.preventDefault();
          finish(true, [row - 1, col]);
        } else if (event.key === 'ArrowDown' && row + 1 < grid.length && rangeOf(row + 1, col)) {
          event.preventDefault();
          finish(true, [row + 1, col]);
        }
      };
      const onBlur = () => finish(true, 0);

      td.dataset.editing = '1';
      td.setAttribute('contenteditable', 'plaintext-only');
      td.textContent = original.trim();
      td.addEventListener('keydown', onKey);
      td.addEventListener('focusout', onBlur);
      td.focus();
      const selection = window.getSelection();
      selection?.selectAllChildren(td);
      selection?.collapseToEnd();
    };

    table.addEventListener('mousedown', (event) => {
      if (event.button !== 0) return;
      const td = (event.target as Element).closest<HTMLTableCellElement>('td, th');
      // Inside the cell being edited, the mouse just moves the caret.
      if (td?.dataset.editing) return;
      // Ctrl/Cmd+click on a link opens it, as outside tables. The editor ignores events in a
      // table, so tell it with an event of our own.
      const link = (event.target as Element).closest<HTMLElement>('[data-href]');
      if ((event.ctrlKey || event.metaKey) && link) {
        event.preventDefault();
        table.dispatchEvent(
          new CustomEvent('md-open-link', { bubbles: true, detail: link.dataset.href }),
        );
        return;
      }
      event.preventDefault();
      const box = (event.target as Element).closest<HTMLElement>('.cm-md-checkbox');
      if (box && td && !event.shiftKey && !view.state.readOnly) {
        // A box in the cell: `☐` to `☑` to `☒` and back (the emoji form is replaced by the plain one).
        const from = view.posAtDOM(wrap) + Number(box.dataset.at);
        const insert = nextBox(view.state.doc.sliceString(from, from + 1));
        view.dispatch({
          changes: { from, to: from + Number(box.dataset.length), insert },
          userEvent: 'input.type',
        });
        return;
      }
      const editable =
        td &&
        !event.shiftKey &&
        !view.state.readOnly &&
        rangeOf(Number(td.dataset.row), Number(td.dataset.col));
      if (td && editable) {
        edit(td);
      } else {
        view.dispatch({ selection: { anchor: view.posAtDOM(wrap) } });
        view.focus();
      }
    });

    if (resume) {
      setTimeout(() => {
        // Only the table that was being edited takes over, wherever it now is.
        if (!resume || !wrap.isConnected || view.posAtDOM(wrap) !== resume.pos) return;
        const { row, col } = resume;
        resume = undefined;
        const next = grid[row]?.[col];
        if (next?.isConnected) edit(next);
      });
    }
    return wrap;
  }
}

export class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly below: boolean,
  ) {
    super();
  }
  eq(other: ImageWidget): boolean {
    return this.src === other.src && this.alt === other.alt && this.below === other.below;
  }
  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement(this.below ? 'div' : 'span');
    wrap.className = this.below ? 'cm-md-image cm-md-image-below' : 'cm-md-image';
    const img = document.createElement('img');
    img.src = this.src;
    img.alt = this.alt;
    // The image changes the height of its line when it loads, so the editor must re-measure.
    img.addEventListener('load', () => view.requestMeasure());
    img.addEventListener('error', () => {
      wrap.className += ' cm-md-image-broken';
      wrap.textContent = this.alt || this.src;
      view.requestMeasure();
    });
    wrap.append(img);
    return revealOnMouseDown(wrap, view);
  }
}

/** The one-character edit that ticks or unticks a task: `[ ]` <-> `[x]` (PLAN.md §3.6). */
export function checkboxChange(start: number, offset: number, checked: boolean) {
  const pos = start + offset;
  return { from: pos, to: pos + 1, insert: checked ? ' ' : 'x' };
}

export class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    /** Where the character between the brackets is, counted from the start of the widget. */
    readonly offset: number,
  ) {
    super();
  }
  eq(other: CheckboxWidget): boolean {
    return this.checked === other.checked && this.offset === other.offset;
  }
  toDOM(view: EditorView): HTMLElement {
    const box = document.createElement('span');
    box.className = 'cm-md-checkbox' + (this.checked ? ' cm-md-checkbox-checked' : '');
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-checked', String(this.checked));
    box.setAttribute('aria-label', l10n.t('Task'));
    const toggle = () => {
      if (view.state.readOnly) return;
      view.dispatch({ changes: checkboxChange(view.posAtDOM(box), this.offset, this.checked) });
    };
    box.addEventListener('mousedown', (event) => {
      event.preventDefault();
      toggle();
    });
    return box;
  }
  ignoreEvent(): boolean {
    return true;
  }
}
