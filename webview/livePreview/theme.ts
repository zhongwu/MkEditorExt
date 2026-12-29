import { EditorView } from '@codemirror/view';
import { MARKER_WIDTH } from './listLayout';

const codeFont = 'var(--vscode-editor-font-family)';
const muted = 'var(--vscode-descriptionForeground)';

/**
 * Styles for the live preview. Colors and fonts come from the VS Code theme, so light, dark and
 * high-contrast themes all work. Nothing here changes size on reveal (PLAN.md §3.5).
 */
export const livePreviewTheme = EditorView.theme({
  '.cm-md-heading': { fontWeight: '600' },
  // As in VS Code's Markdown preview, a thin line under level 1 and 2 headings.
  '.cm-md-h1': {
    fontSize: '1.6em',
    borderBottom: '1px solid rgba(128, 128, 128, 0.35)',
    paddingBottom: '0.2em',
  },
  '.cm-md-h2': {
    fontSize: '1.4em',
    borderBottom: '1px solid rgba(128, 128, 128, 0.35)',
    paddingBottom: '0.2em',
  },
  '.cm-md-h3': { fontSize: '1.2em' },
  '.cm-md-h4': { fontSize: '1.1em' },
  '.cm-md-h6': { color: muted },
  '.cm-md-setext-mark': { color: muted },
  '.cm-md-setext-hidden': { fontSize: '0', lineHeight: '0', height: '0', overflow: 'hidden' },

  '.cm-md-strong': { fontWeight: 'bold' },
  '.cm-md-em': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through' },
  '.cm-md-code': {
    fontFamily: codeFont,
    fontSize: '0.92em',
    // The colour that goes with textPreformat-foreground, which colours the code text.
    backgroundColor:
      'var(--vscode-textPreformat-background, var(--vscode-textCodeBlock-background))',
    borderRadius: '3px',
    padding: '0 2px',
  },
  '.cm-md-link': {
    color: 'var(--vscode-textLink-foreground)',
    textDecoration: 'underline',
    textUnderlineOffset: '2px',
  },

  '.cm-line.cm-md-quote': {
    paddingLeft: '40px',
    // A bar in the left padding, drawn as a background so it costs no width.
    backgroundImage:
      'linear-gradient(to right, transparent 24px, var(--md-quote-bar, var(--vscode-textBlockQuote-border)) 24px, var(--md-quote-bar, var(--vscode-textBlockQuote-border)) 27px, transparent 27px)',
  },
  '.cm-md-bullet, .cm-md-listmark': { color: muted },
  // The marker hangs to the left of the item's text, so wrapped lines line up under the text.
  // The marker sits just before the text, right-aligned in its slot, as in VS Code's preview.
  '.cm-md-bullet': {
    display: 'inline-block',
    marginLeft: '-' + MARKER_WIDTH,
    paddingRight: '0.55em',
    boxSizing: 'border-box',
    textAlign: 'right',
  },
  // A number or a shown `-`, followed by its space: about as wide as the bullet's slot.
  '.cm-md-listmark': {
    display: 'inline-block',
    minWidth: '1.3em',
    marginLeft: '-' + MARKER_WIDTH,
    textAlign: 'right',
  },

  '.cm-line.cm-md-frontmatter-source': { fontFamily: codeFont, fontSize: '0.92em', color: muted },

  '.cm-md-mathsrc': { fontFamily: codeFont, fontSize: '0.92em' },
  '.cm-md-math-display': { margin: '0.4em 24px', textAlign: 'center', overflowX: 'auto' },
  '.cm-md-math-error': { color: 'var(--vscode-errorForeground)' },
  '.cm-md-mermaid': {
    position: 'relative',
    margin: '0.4em 24px',
    textAlign: 'center',
    color: muted,
    fontSize: '0.9em',
  },
  '.cm-md-mermaid-done .cm-md-mermaid-stage svg': { maxWidth: '100%', height: 'auto' },
  // Zooming is a transform inside this frame, so it never moves the text below.
  '.cm-md-mermaid-frame': { overflow: 'hidden' },
  '.cm-md-mermaid-stage': { transformOrigin: '0 0' },
  '.cm-md-mermaid-pannable': { cursor: 'grab' },
  '.cm-md-mermaid-panning': { cursor: 'grabbing' },
  '.cm-md-mermaid-zoom': {
    display: 'none',
    position: 'absolute',
    top: '4px',
    right: '4px',
    gap: '2px',
    padding: '2px',
    border:
      '1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border, rgba(128, 128, 128, 0.35)))',
    borderRadius: '4px',
    backgroundColor: 'var(--vscode-editorWidget-background, var(--vscode-editor-background))',
  },
  // Transparent, not hidden, until needed: the buttons must stay reachable with Tab.
  '.cm-md-mermaid-done .cm-md-mermaid-zoom': { display: 'flex', opacity: '0' },
  '.cm-md-mermaid-done:hover .cm-md-mermaid-zoom, .cm-md-mermaid-zoom:focus-within': {
    opacity: '1',
  },
  '.cm-md-mermaid-zoom button': {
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
  '.cm-md-mermaid-zoom button:hover': {
    backgroundColor: 'var(--vscode-toolbar-hoverBackground, var(--vscode-list-hoverBackground))',
  },
  '.cm-md-mermaid-zoom button:focus-visible': {
    outline: '1px solid var(--vscode-focusBorder)',
    outlineOffset: '-1px',
  },
  '.cm-md-mermaid-error': { color: 'var(--vscode-errorForeground)', textAlign: 'left' },

  '.cm-md-alert': { '--md-quote-bar': 'var(--md-alert-color)' },
  '.cm-md-alert-note': { '--md-alert-color': 'var(--vscode-textLink-foreground)' },
  '.cm-md-alert-tip': { '--md-alert-color': 'var(--vscode-testing-iconPassed, #3fb950)' },
  '.cm-md-alert-important': { '--md-alert-color': 'var(--vscode-charts-purple, #a371f7)' },
  '.cm-md-alert-warning': { '--md-alert-color': 'var(--vscode-editorWarning-foreground)' },
  '.cm-md-alert-caution': { '--md-alert-color': 'var(--vscode-editorError-foreground, #f14c4c)' },
  '.cm-md-alert-title': { color: 'var(--md-alert-color)', fontWeight: '600' },

  '.cm-md-footnote-ref': {
    fontSize: '0.75em',
    verticalAlign: 'super',
    lineHeight: '0',
    color: 'var(--vscode-textLink-foreground)',
    cursor: 'help',
  },
  '.cm-md-footnote-label': { color: muted, fontSize: '0.85em' },

  '.cm-md-html': { margin: '0.4em 24px' },
  '.cm-md-html img': { maxWidth: '100%' },

  '.cm-md-hr': {
    margin: '0.6em 24px',
    borderTop: '1px solid var(--vscode-textBlockQuote-border)',
  },

  '.cm-md-table-wrap': { margin: '0.4em 24px' },
  '.cm-md-table': { borderCollapse: 'collapse' },
  '.cm-md-table-bar': {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '4px',
    marginTop: '4px',
  },
  '.cm-md-table-bar button': {
    padding: '1px 6px',
    border: '1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border, transparent))',
    borderRadius: '3px',
    backgroundColor: 'var(--vscode-editorWidget-background, var(--vscode-editor-background))',
    color: 'var(--vscode-foreground)',
    fontFamily: 'var(--vscode-font-family)',
    fontSize: '0.8em',
    cursor: 'pointer',
  },
  '.cm-md-table-bar button:hover:not(:disabled)': {
    backgroundColor: 'var(--vscode-toolbar-hoverBackground, var(--vscode-list-hoverBackground))',
  },
  '.cm-md-table-bar button:disabled': {
    opacity: '0.4',
    cursor: 'default',
  },
  '.cm-md-table th, .cm-md-table td': {
    border: '1px solid var(--vscode-textBlockQuote-border)',
    padding: '3px 10px',
    // The editor's line wrapping breaks text "anywhere", which lets a narrow column shrink until a
    // word is split into single letters. Here a word is only broken if it cannot fit on a line.
    wordBreak: 'normal',
    overflowWrap: 'break-word',
  },
  '.cm-md-table th': {
    fontWeight: '600',
    backgroundColor: 'var(--vscode-textCodeBlock-background)',
  },
  '.cm-md-table code': {
    fontFamily: codeFont,
    fontSize: '0.92em',
    backgroundColor:
      'var(--vscode-textPreformat-background,var(--vscode-textCodeBlock-background))',
  },

  '.cm-md-frontmatter': {
    margin: '0.4em 24px',
    padding: '6px 12px',
    fontFamily: codeFont,
    fontSize: '0.9em',
    color: muted,
    border: '1px solid var(--vscode-textBlockQuote-border)',
    borderRadius: '4px',
  },
  '.cm-md-frontmatter-title': { fontWeight: '600', marginBottom: '2px' },
  '.cm-md-frontmatter-key': { marginRight: '0.6em', color: 'var(--vscode-editor-foreground)' },

  '.cm-md-image img': { maxWidth: '100%', verticalAlign: 'middle' },
  '.cm-md-image-below': { padding: '2px 24px' },
  '.cm-md-image-broken': { color: muted, fontStyle: 'italic' },

  '.cm-md-checkbox': {
    display: 'inline-block',
    width: '0.95em',
    height: '0.95em',
    marginRight: '0.4em',
    verticalAlign: '-0.1em',
    border: '1px solid var(--vscode-descriptionForeground)',
    borderRadius: '3px',
    cursor: 'pointer',
    boxSizing: 'border-box',
    textAlign: 'center',
    lineHeight: '0.9em',
    fontSize: '0.85em',
  },
  '.cm-md-checkbox-checked': {
    backgroundColor: 'var(--vscode-textLink-foreground)',
    borderColor: 'var(--vscode-textLink-foreground)',
    color: 'var(--vscode-editor-background)',
  },
  '.cm-md-checkbox-checked::after': { content: '"\u2713"' },
  // The third state, `\u2612`: crossed out, in the error colour.
  '.cm-md-checkbox-crossed': {
    backgroundColor: 'var(--vscode-editorError-foreground, #f14c4c)',
    borderColor: 'var(--vscode-editorError-foreground, #f14c4c)',
    color: 'var(--vscode-editor-background)',
  },
  '.cm-md-checkbox-crossed::after': { content: '"\u2715"' },

  '.cm-md-table td, .cm-md-table th': { cursor: 'text' },
  '.cm-md-table [contenteditable]': {
    outline: '1px solid var(--vscode-focusBorder)',
    outlineOffset: '-1px',
    whiteSpace: 'pre-wrap',
  },
  '.cm-line.cm-md-fence-hidden': {
    lineHeight: '0.5',
    overflow: 'hidden',
  },
  '.cm-line.cm-md-fence-open': {
    fontFamily: 'var(--vscode-font-family)',
    fontSize: '0.8em',
    lineHeight: '1.4',
    paddingTop: '2px',
  },
  '.cm-md-fence-bar': {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    color: muted,
    userSelect: 'none',
  },
  '.cm-md-fence-lang': {
    textTransform: 'lowercase',
  },
  '.cm-md-fence-copy': {
    padding: '0 6px',
    border: '1px solid transparent',
    borderRadius: '3px',
    background: 'transparent',
    color: muted,
    font: 'inherit',
    cursor: 'pointer',
  },
  '.cm-md-fence-copy:hover': {
    color: 'var(--vscode-foreground)',
    backgroundColor: 'var(--vscode-toolbar-hoverBackground, var(--vscode-list-hoverBackground))',
  },
  '.cm-md-fence-copy:focus-visible': {
    outline: '1px solid var(--vscode-focusBorder)',
  },
  '.cm-line.cm-md-codeblock': {
    fontFamily: codeFont,
    fontSize: '0.92em',
    backgroundColor: 'var(--vscode-textCodeBlock-background)',
  },
});
