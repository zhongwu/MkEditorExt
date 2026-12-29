// Messages exchanged between the extension host and the webview (PLAN.md §3.2).
// This file is imported by both sides, so it must contain types and plain functions only.

import { IMAGE_TYPES } from './images';

/** A zero-based position, counted the same way as VS Code's `Position`. */
export interface LinePosition {
  line: number;
  character: number;
}

/**
 * One replacement. Ranges refer to the document as it was *before* the edit,
 * for every change in the same message (the same rule `WorkspaceEdit` uses).
 */
export interface TextChange {
  range: { start: LinePosition; end: LinePosition };
  text: string;
}

/** How the editor shows the document (PLAN.md §3.5). */
export type Mode = 'live' | 'source' | 'reading';

export const MODES: readonly Mode[] = ['live', 'source', 'reading'];

/** The file formats Export can make. */
export type ExportFormat = 'html' | 'pdf';

export const EXPORT_FORMATS: readonly ExportFormat[] = ['html', 'pdf'];

/** A fenced code block sent to the webview for syntax highlighting during export. */
export interface CodeBlockInput {
  lang: string;
  code: string;
}

/** Messages handled by DocumentSync. */
export type SyncMessage =
  | { type: 'ready' }
  | { type: 'edit'; id: number; baseVersion: number; changes: TextChange[] }
  | { type: 'undo' }
  | { type: 'redo' };

export type WebviewMessage =
  | SyncMessage
  | { type: 'openLink'; href: string }
  | { type: 'setMode'; mode: Mode }
  /** An image from the clipboard or a drop; `data` is its bytes in base64. */
  /** Ask the host to let the user pick an image file to insert. */
  | { type: 'chooseImage' }
  | { type: 'export'; format: ExportFormat }
  /** The diagrams drawn for `drawDiagrams` `id`, as SVG, in order; null where one failed. */
  | { type: 'diagrams'; id: number; svgs: (string | null)[] }
  /** Highlighted HTML for `highlightCode` `id`, in order; null where highlighting was unavailable. */
  | { type: 'highlightedCode'; id: number; html: (string | null)[] }
  | { type: 'pasteImage'; id: number; name: string; mime: string; data: string };

/** Settings the webview needs, from the `mdEditor.*` configuration. */
export interface EditorSettings {
  /** CSS font-family for prose; empty means VS Code's UI font. */
  proseFontFamily: string;
  /** The document's folder as a webview URI, for resolving relative image paths. */
  baseUri: string;
  /** Draw raw HTML blocks, sanitized, instead of showing their source. */
  renderHtml: boolean;
  /** The user's own CSS for the editor; empty for none. */
  customCss: string;
}

/**
 * Every `edit` is answered by exactly one `ack` or one `replace` carrying its `id`.
 * A `replace` without an `id` reports a change made outside the webview.
 */
export type SyncHostMessage =
  | { type: 'init'; text: string; version: number }
  | { type: 'ack'; id: number; version: number }
  | { type: 'replace'; text: string; version: number; id?: number };

/** `mode` is sent before `init`, and again when the `mdEditor.setMode` command changes it. */
export type HostMessage =
  | SyncHostMessage
  | { type: 'settings'; settings: EditorSettings }
  | { type: 'mode'; mode: Mode }
  /** The image sent as `pasteImage` `id` was saved at `path`, relative to the document. */
  | { type: 'imageSaved'; id: number; path: string; alt?: string }
  /** Put the cursor at the start of this line and scroll it into view. */
  | { type: 'revealLine'; line: number }
  /** The text of the file as Git has it, for the change bars; null if it is not in Git. */
  | { type: 'gitBase'; text: string | null }
  /** Jump to the next or previous Git change in the document. */
  | { type: 'navigateChange'; direction: 'next' | 'previous' }
  /** Draw these Mermaid sources and answer with `diagrams` (for Export to HTML). */
  | { type: 'drawDiagrams'; id: number; sources: string[] }
  /** Highlight these fenced code blocks and answer with `highlightedCode` (for Export to HTML). */
  | { type: 'highlightCode'; id: number; blocks: CodeBlockInput[] };

/** Most diagrams or code blocks one export asks for, and longest SVG/HTML accepted for each. */
export const MAX_DIAGRAMS = 200;
export const MAX_CODE_BLOCKS = 200;
const MAX_SVG_LENGTH = 2_000_000;
const MAX_HIGHLIGHTED_HTML = 2_000_000;

/** Longest link target the host will try to open. */
const MAX_HREF_LENGTH = 2048;

function isPosition(value: unknown): value is LinePosition {
  const p = value as LinePosition;
  return (
    typeof p === 'object' &&
    p !== null &&
    Number.isInteger(p.line) &&
    Number.isInteger(p.character) &&
    p.line >= 0 &&
    p.character >= 0
  );
}

function isTextChange(value: unknown): value is TextChange {
  const c = value as TextChange;
  return (
    typeof c === 'object' &&
    c !== null &&
    typeof c.text === 'string' &&
    typeof c.range === 'object' &&
    c.range !== null &&
    isPosition(c.range.start) &&
    isPosition(c.range.end)
  );
}

/** Checks a message from the webview before the host acts on it. */
export function isWebviewMessage(value: unknown): value is WebviewMessage {
  const m = value as WebviewMessage;
  if (typeof m !== 'object' || m === null) {
    return false;
  }
  switch (m.type) {
    case 'ready':
    case 'undo':
    case 'redo':
      return true;
    case 'edit':
      return (
        Number.isInteger(m.id) &&
        Number.isInteger(m.baseVersion) &&
        Array.isArray(m.changes) &&
        m.changes.every(isTextChange)
      );
    case 'openLink':
      return typeof m.href === 'string' && m.href.length <= MAX_HREF_LENGTH;
    case 'chooseImage':
      return true;
    case 'diagrams':
      return (
        Number.isInteger(m.id) &&
        Array.isArray(m.svgs) &&
        m.svgs.length <= MAX_DIAGRAMS &&
        m.svgs.every(
          (svg) => svg === null || (typeof svg === 'string' && svg.length <= MAX_SVG_LENGTH),
        )
      );
    case 'highlightedCode':
      return (
        Number.isInteger(m.id) &&
        Array.isArray(m.html) &&
        m.html.length <= MAX_CODE_BLOCKS &&
        m.html.every(
          (item) =>
            item === null || (typeof item === 'string' && item.length <= MAX_HIGHLIGHTED_HTML),
        )
      );
    case 'export':
      return EXPORT_FORMATS.includes(m.format);
    case 'setMode':
      return MODES.includes(m.mode);
    case 'pasteImage':
      return (
        Number.isInteger(m.id) &&
        typeof m.name === 'string' &&
        m.name.length <= 255 &&
        typeof m.mime === 'string' &&
        Object.hasOwn(IMAGE_TYPES, m.mime) &&
        typeof m.data === 'string'
      );
    default:
      return false;
  }
}
