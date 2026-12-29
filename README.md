English | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md)

# Markdown Minimal Diff Editor

A live-preview Markdown editor for VS Code. Formatting is shown rendered as you type, and it **never rewrites parts of the file you didn't touch**.

![The editor showing a heading, a tip, a task list, a table, math and an image, with the cursor in a line where the italic symbols are revealed, and change bars at the left of the lines that differ from Git](images/live-editing.png)

## Change one word, and one word changes

Most WYSIWYG Markdown editors convert your file into their own document format and write it back out when you save. That can quietly reformat lists, swap `*` for `_` or re-space tables, so changing one word produces a large Git diff.

This extension edits the file's text directly and draws the rendered look over it. Make `bold` italic as well and this is the whole diff:

```diff
-Some **bold** text
+Some ***bold*** text
```

Here is a recording of the editor. The panel on the right is the diff built from the edits the editor sends to the file: making a word italic changes one line by two characters, and ticking a task changes one character.

![The editor next to a diff: making a word italic adds two asterisks, and ticking a task changes a space to an x](images/clean-diff.gif)

Everything else in the file stays as it was, including your line endings (`\r\n` files stay `\r\n`). This is checked by tests on every command and widget action, and by a test that opens each sample file, types, undoes and saves, and compares the bytes.

## Features

- **Live mode:** headings are large, bold is bold, and links, images, tables, task checkboxes, math and diagrams appear in place. The Markdown symbols (`**`, `#`, `[text](url)`) show only around the cursor, so you can still edit them directly.
- **Source mode:** plain Markdown with syntax highlighting. It is also the best mode for screen readers.
- **Reading mode:** fully rendered and read-only.
- **GitHub-style Markdown:** tables, task lists, strikethrough, autolinks, alerts (`> [!NOTE]`), footnotes, front matter, math with KaTeX (`$x^2$` and `$$…$$`) and Mermaid diagrams.
- **Tables you can edit in place:** click a cell and type. `Tab` moves to the next cell and `ArrowUp`/`ArrowDown` move between rows, with buttons to insert or delete rows and columns without re-aligning the table. Only the touched cells or pipes change in the file. A `☐`, `☑` or `☒` anywhere in a cell is drawn as a checkbox, and each click goes to the next of the three (open, done, crossed out, then open again). While the cursor is in a cell (you are editing it, or the table shows its source), the toolbar's `☐` and `☑` buttons type them, and a `[ ]` or `[x]` you type becomes `☐` or `☑` when you leave the cell. They are ordinary characters, so every app shows them. Inline math (`$x$`) inside cells is drawn too.
- **Task checkboxes:** a click toggles `[ ]` and `[x]`, a one-character edit.
- **Fenced code blocks:** syntax-highlighted in place; when the cursor is outside a block, its header shows the language name and a **Copy** button.
- **Change bars for files under Git:** as in VS Code's own editor, a green bar marks added lines, a blue bar changed lines and a red mark where lines were removed, compared with the staged version of the file. They follow your typing and use VS Code's built-in Git extension. Click any bar to peek at the diff inline and revert that change, or jump between changes with `Alt+F5` / `Shift+Alt+F5`.
- **Drawn like VS Code's Markdown preview:** lists are indented the same way (with `•`, `◦` and `▪` for nested bullets), and level 1 and 2 headings have a thin line under them.
- **Formatting toolbar and shortcuts**, list continuation on Enter, pasted links, and **Find and Replace** (`Ctrl/Cmd+F`, `Ctrl+H`) that searches the whole document and reveals hidden Markdown source when jumping to a match.
- **Images:** paste or drop an image file (hold Shift while dropping) and it is saved to an `assets/` folder next to the document. Or use the Image button.
- **Go to Heading**, `#anchor` autocompletion after `](#`, and working `#anchor` links. Ctrl/Cmd+click a link to open it, also inside a table cell, and a link such as `other.md#usage` opens that file in this editor at the heading.
- **Export to HTML or PDF** from the toolbar or the Command Palette. Images, syntax-highlighted code and math are embedded, and Mermaid diagrams are drawn.
- **Word count** in the status bar while the editor is active.
- Works with VS Code's own save, undo and redo, the unsaved-changes marker and Git, and in remote windows (checked in WSL).
- Follows your VS Code theme (light, dark and high contrast), fonts and theme switches (Mermaid diagrams redraw automatically). Raw HTML is shown as source unless you turn on rendering, and then it is sanitized.
- The interface is also in Simplified and Traditional Chinese, following VS Code's display language.

## How editing works

You type in the document itself. There is no separate preview pane. Formatting is drawn over your text, and the Markdown symbols reappear where the cursor is, so you can edit them.

With the cursor on another line, the formatting is drawn and the symbols are hidden. Click into bold, italic or link text and its symbols appear. Move away and they hide again:

![Clicking into bold, italic and link text shows their Markdown symbols, and moving away hides them](images/symbols.gif)

- **Format text:** select it and use the toolbar buttons or the shortcuts below.
- **Tasks:** click a checkbox to tick or untick it, or press `Ctrl/Cmd+Enter` on the line.
- **Tables:** click a cell and type. `Tab` moves to the next cell. Move the cursor into the table with the arrow keys to see its Markdown source.
- **Lists:** `Enter` continues a list, and `Enter` on an empty item ends it.
- **Pictures:** paste or drop an image, or use the Image button.
- **Change mode:** **Live** (a pencil), **Source** (the Markdown mark) and **Reading** (an eye) are icon buttons at the top right of the editor. Hover over one to see its name.

Editing a table: click a cell, type, and press `Tab` for the next cell.

![Typing in one table cell, then pressing Tab and typing in the next](images/table-editing.gif)

## Math and diagrams

Write math between `$` signs, or between `$$` lines for a block. Draw a diagram in a fenced block marked `mermaid`:

````markdown
Inline math sits in a sentence: $E = mc^2$.

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$

```mermaid
graph LR
  A[Open file] --> B{Markdown?}
  B -- yes --> C[Live preview]
  B -- no --> D[Text editor]
```
````

They are drawn in place, in the colours of your VS Code theme, inside list items too:

![KaTeX math, a flowchart and a sequence diagram, drawn in the editor](images/math-and-diagrams.png)

Click a formula or diagram to see and edit its source. A formula or diagram with a mistake shows the error and keeps your text.

Zoom a diagram with the buttons in its corner or with `Ctrl/Cmd` and the mouse wheel, and drag to move around in it. This changes only the view, not the file or an export.

## Using it

Open a `.md` file, right-click its tab, choose **Reopen Editor With…**, then **Markdown Minimal Diff Editor**. It never replaces VS Code's default editor unless you make it the default. You can also use the button in the title bar of a Markdown file, or run **Markdown Minimal Diff Editor: Open in Markdown Minimal Diff Editor** from the Command Palette.

### Shortcuts

| Keys | Does |
|---|---|
| `Ctrl/Cmd+B`, `I`, `E` | Bold, italic, inline code |
| `Ctrl/Cmd+Alt+K` | Link |
| `Ctrl/Cmd+Shift+X` | Strikethrough |
| `Ctrl/Cmd+Alt+1` – `3` | Heading 1 – 3 |
| `Ctrl/Cmd+Shift+7`, `8`, `9` | Numbered list, bulleted list, quote |
| `Ctrl/Cmd+Enter` | Tick or untick the task on the line |
| `Ctrl/Cmd+Alt+M` | Switch to Source mode and back |
| `Ctrl/Cmd+Shift+O` | Go to Heading |
| `Alt+F5`, `Shift+Alt+F5` | Next / previous Git change |
| `Ctrl/Cmd+F`, `Ctrl+H` | Find and replace |

### Settings

| Setting | Does |
|---|---|
| `mdEditor.defaultMode` | The mode a file opens in: `live`, `source` or `reading` |
| `mdEditor.proseFontFamily` | A font for the text (VS Code's UI font by default) |
| `mdEditor.renderHtml` | Draw raw HTML blocks, sanitized, instead of showing their source |
| `mdEditor.customCss` | Your own CSS for the editor. User settings only. |
| `mdEditor.browserPath` | Chrome, Edge or Chromium for PDF export, if it is somewhere unusual. User settings only. |

### Export to PDF

PDF export uses Google Chrome or Microsoft Edge installed on the same machine as the extension. It looks in the usual places and shows an error if it finds neither. Nothing is bundled.

## Limits

- VS Code's Outline view and breadcrumbs stay empty in this editor, because VS Code only fills them for text editors. Use **Go to Heading** (`Ctrl/Cmd+Shift+O`) instead, or reopen the file in the Text Editor to see the Outline.
- Change bars need the file to be on disk in a Git repository, and the built-in Git extension to be enabled.
- Math, diagrams and tables inside a quote (`> `) are shown as source.
- Very large files (over 10 MB) take a few seconds to be formatted at the far end after you jump there.
- Images next to a document on a virtual file system (such as a GitHub repository opened in the editor) cannot be shown.

## Development

Requires Node.js 22 or later.

```sh
npm install
npm run build              # bundle the extension and webview into dist/
npm run watch              # rebuild on change
npm test                   # unit tests (Vitest)
npm run test:integration   # integration tests in a downloaded copy of VS Code
npm run lint               # ESLint
npm run typecheck          # TypeScript
```

To try it, open this folder in VS Code and press **F5**. In the new window, open a `.md` file, right-click its tab, choose **Reopen Editor With…**, then **Markdown Minimal Diff Editor**.

| Folder | Contents |
|---|---|
| `src/` | Extension host: the custom editor provider, the host side of the sync, export |
| `webview/` | The editor inside the webview: CodeMirror setup, the live preview and the webview side of the sync |
| `l10n/`, `package.nls.*.json` | Translations of the interface (a test checks they cover every message) |
| `test/unit/` | Unit tests, including randomized simulations of the sync and of the preview |
| `test/integration/` | Tests that run inside VS Code |
| `test/corpus/` | Sample Markdown files that every minimal-diff test runs on |

The design and roadmap are in [PLAN.md](PLAN.md). Manual checks before a release are in [TESTING.md](TESTING.md).

## Licence

[MIT](LICENSE)
