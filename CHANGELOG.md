# Changelog

## 0.1.16 (2026-12-29)

- Click a Git change bar to see that change in place, with the removed and added lines and the changed text highlighted. A button in the panel reverts just that change to the staged text (not in Reading mode). `Alt+F5` and `Shift+Alt+F5` go to the next and previous change.
- Git change bars are easier to click, and also appear beside tables, diagrams and other drawn blocks.
- Mermaid diagrams can be zoomed with the buttons in their corner or with `Ctrl/Cmd` and the mouse wheel, and moved by dragging. A click still opens the source, now when the button is released.

## 0.1.15 (2026-11-16)

- A table row with a formula that contains pipes, such as `$|G_x|$`, keeps the formula in one cell. Before, each pipe started a new cell and the row grew wider than the table. The HTML and PDF export does the same, and so do the column insert and delete actions. GitHub and VS Code's own preview still split such a row; writing the pipes as `\|` works everywhere, and editing the cell in the table does that for you.
- A row with more cells than the table has columns shows only the columns, as on GitHub.

## 0.1.14 (2026-11-16)

- Find and Replace (`Ctrl/Cmd+F`, `Ctrl+H` on Windows/Linux, `Cmd+Alt+F` on macOS) with a VS Code-style floating panel, match counts, and automatic source reveal when jumping to matches inside widgets.
- Fenced code blocks show their language label and a Copy button on the opening line when the cursor is outside the block.
- Table editing improvements: row and column insert/delete actions without re-aligning the table, `ArrowUp`/`ArrowDown` navigation between rows, and inline math (`$x$`) rendered inside cells.
- `#heading` anchor autocompletion when typing `](#`.
- Fenced code blocks are syntax-highlighted in HTML and PDF exports (when exported from an open editor).
- Status bar word count when the editor is active.
- Mermaid diagrams redraw automatically when switching VS Code themes.
- IME composition edits are buffered until composition ends so undo removes the committed word in one step.
- Git change bars use Myers diff so far-apart edits in large files stay separate.

## 0.1.13 (2026-11-08)

- The README has new screenshots and animated examples that show the current look: the icon buttons, the line under headings, list indents and the Git change bars. It also describes the change bars and the title-bar button.

## 0.1.12 (2026-11-07)

- A file under Git gets change bars at the left, as in VS Code's own editor: green for added lines, blue for changed lines and a red mark where lines were removed. They compare with the staged text and follow your typing.
- The Live, Source and Reading buttons in the toolbar are icons.
- A heading underlined with `===` or `---` no longer shows the underline until the cursor is on the heading. Level 1 and 2 headings have a thin line under them, as in VS Code's Markdown preview.

## 0.1.11 (2026-11-06)

- Lists are indented as in VS Code's Markdown preview. The bullet or number sits just before the text, wrapped lines line up under the text, and each nested level moves further in. Nested bullets are drawn as `•`, `◦` and `▪`. Tables, formulas and diagrams inside a list item line up with its text.
- Ctrl/Cmd+click on a link inside a table cell opens it. Before, it started editing the cell.

## 0.1.10 (2026-11-04)

- A link to another file with a heading, such as `other.md#usage`, opens that file in this editor at the heading. Before, it opened at the top, or in the plain text editor. The same works when the file is already open in a background tab, and a link to the current file scrolls in place.
- Heading text keeps the underscores inside words (`pass_word_check`) and drops those used for emphasis (`_note_`). This also fixes `#anchor` links to such headings.
- The HTML and PDF export takes its title from a heading underlined with `===` or `---` too. Before, it was "Document".
- Closing the editor during an export no longer leaves it waiting for the diagrams.
- A button in the title bar of a Markdown file opens it in this editor.
- Tab in the last cell of a table adds a new row.

## 0.1.9 (2026-11-03)

- A table cell box has a third state, `☒` (crossed out, drawn in red). Each click goes `☐`, `☑`, `☒` and back to `☐`.
- The extension is listed under the categories Programming Languages, Visualization and Other (it was only Other), so it shows up where people look for Markdown tools.

## 0.1.8 (2026-11-03)

- A `☐` or `☑` anywhere in a table cell (the emoji form from the Windows emoji picker too) is drawn as a checkbox, and a click switches it, a one-character edit. While the cursor is in a cell (you are editing it, or the table shows its source), the toolbar's `☐` and `☑` buttons type them, and a `[ ]` or `[x]` you type becomes `☐` or `☑` when you leave the cell (not in `code`). They are ordinary characters, so every app shows them.
- Table columns no longer shrink until a word is split into single letters (`ID` showed as `I` and `D`). This made header cells tiny and hard to click.

## 0.1.7 (2026-11-02)

- Tables inside bulleted and numbered lists are drawn as tables, indented under the list text, and their cells can be edited in place. Before, they were shown as source.
- A horizontal rule (`---`) inside a list is drawn as a line. Before, it was shown as source.
- A file opens fully drawn. Before, its first line showed its Markdown symbols because the cursor started there. The symbols appear once you click, type or move the cursor.
- The interface is translated into Simplified and Traditional Chinese, following VS Code's display language. The README is also available in both.

## 0.1.6 (2026-11-01)

- Math (`$$` blocks and `math` fences) and Mermaid diagrams are drawn inside bulleted and numbered lists, at any depth, indented under the list text. Before, they were shown as source there.
- A Mermaid diagram inside a list keeps all its lines. Before, only the first line was read.

## 0.1.5 (2026-10-30)

- The extension is also on Open VSX, for VSCodium, Cursor and other editors that use it.
- The README says that VS Code's Outline view and breadcrumbs stay empty in this editor, and to use Go to Heading instead.

## 0.1.4 (2026-10-28)

- The README has animated examples of the clean diff, the symbols at the cursor and table editing.

## 0.1.3 (2026-10-28)

- After a heading, list or quote button, the cursor lands after the marker, so you can type straight away.

## 0.1.2 (2026-10-28)

- The README shows how editing works, and examples of math and diagrams.

## 0.1.1 (2026-10-28)

- The link shortcut is now `Ctrl/Cmd+Alt+K`. `Ctrl+K` used to insert `[](url)`, which broke VS Code's `Ctrl+K` chords such as `Ctrl+K Ctrl+T`.
- Inline code is readable in light themes.

## 0.1.0 (2026-10-28)

The first release.

- Live, Source and Reading modes, with the Markdown symbols shown only around the cursor.
- The file is edited as text, so an edit changes only what it has to, and `\r\n` files stay `\r\n`.
- Live preview of headings, emphasis, links, quotes, lists, code, task checkboxes, tables, images, horizontal rules, front matter, GitHub alerts, footnotes, math (KaTeX), Mermaid diagrams and, if you turn it on, sanitized raw HTML.
- Edit table cells in place.
- Formatting toolbar and shortcuts, Go to Heading, `#anchor` links, and pasting or dropping images into an `assets/` folder.
- Export to HTML and to PDF (PDF needs Chrome or Edge on the same machine).
- Settings for the default mode, the text font, raw HTML, your own CSS and the browser used for PDF.
- Works with VS Code's save, undo and redo, Git, remote windows and untrusted folders.
- Fast on large files: typing stays under about 35 ms at 5 MB.
