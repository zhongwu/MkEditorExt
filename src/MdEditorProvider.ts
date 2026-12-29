import * as vscode from 'vscode';
import { DocumentSync } from './DocumentSync';
import { findAnchor, findHeadings } from './headings';
import { GitBaseWatcher } from './gitBase';
import { classifyLink } from './links';
import { pickImage, saveImage } from './saveImage';
import {
  MODES,
  isWebviewMessage,
  type CodeBlockInput,
  type EditorSettings,
  type HostMessage,
  type Mode,
  type TextChange,
} from './protocol';
import { getNonce } from './util/nonce';
import { countWords } from './wordCount';

/** The longest custom stylesheet that is passed on to the editor. */
const MAX_CUSTOM_CSS = 50_000;

/** How long an export waits for the editor to draw its diagrams. */
const DIAGRAM_TIMEOUT_MS = 30_000;

/** Where the last mode the user picked is remembered, per workspace. */
const MODE_KEY = 'mdEditor.mode';

/** One open editor: its panel and the mode it is showing. */
interface OpenEditor {
  panel: vscode.WebviewPanel;
  document: vscode.TextDocument;
  post(message: HostMessage): void;
  chooseImage(): Promise<void>;
  mode: Mode;
  /** A line to scroll to once the page has loaded (a hidden tab's page is not loaded). */
  pendingLine?: number;
}

interface PendingRequest<T> {
  editor: OpenEditor;
  timer: ReturnType<typeof setTimeout>;
  resolve(value: T | undefined): void;
}

export class MdEditorProvider implements vscode.CustomTextEditorProvider {
  static readonly viewType = 'mdEditor.editor';

  private readonly editors = new Set<OpenEditor>();
  private readonly webviewRequests = new Map<number, PendingRequest<unknown>>();
  private nextRequestId = 1;
  /** Lines to scroll to in editors that are about to open, by document. */
  private readonly pendingReveals = new Map<string, number>();
  private statusBarItem: vscode.StatusBarItem | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly workspaceState: vscode.Memento,
  ) {}

  register(): vscode.Disposable {
    const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.statusBarItem = statusBarItem;
    this.updateStatusBar();
    return vscode.Disposable.from(
      vscode.window.registerCustomEditorProvider(MdEditorProvider.viewType, this, {
        supportsMultipleEditorsPerDocument: true,
      }),
      statusBarItem,
    );
  }

  /** The mode of the editor that has focus, or undefined if none does. */
  activeMode(): Mode | undefined {
    return this.activeEditor()?.mode;
  }

  /** Switches the editor that has focus; returns false if there isn't one. */
  setActiveMode(mode: Mode): boolean {
    const editor = this.activeEditor();
    if (!editor) {
      return false;
    }
    editor.mode = mode;
    void this.workspaceState.update(MODE_KEY, mode);
    editor.post({ type: 'mode', mode });
    return true;
  }

  /** Lets the user pick a heading in the focused editor and jumps there. */
  async goToHeading(): Promise<boolean> {
    const editor = this.activeEditor();
    if (!editor) {
      return false;
    }
    const headings = findHeadings(editor.document.getText());
    if (headings.length === 0) {
      void vscode.window.showInformationMessage(vscode.l10n.t('This document has no headings.'));
      return true;
    }
    const choice = await vscode.window.showQuickPick(
      headings.map((heading) => ({
        label: `${'    '.repeat(heading.level - 1)}${heading.text || vscode.l10n.t('(empty heading)')}`,
        description: `H${heading.level}`,
        line: heading.line,
      })),
      { title: vscode.l10n.t('Go to heading'), matchOnDescription: false },
    );
    if (choice) {
      editor.post({ type: 'revealLine', line: choice.line });
    }
    return true;
  }

  /** Lets the user pick an image for the focused editor; returns false if none has focus. */
  async insertImage(): Promise<boolean> {
    const editor = this.activeEditor();
    if (!editor) {
      return false;
    }
    await editor.chooseImage();
    return true;
  }

  /** Jumps to the next or previous Git change in the focused editor; returns false if none has focus. */
  navigateChange(direction: 'next' | 'previous'): boolean {
    const editor = this.activeEditor();
    if (!editor) {
      return false;
    }
    editor.post({ type: 'navigateChange', direction });
    return true;
  }

  /** The document of the editor that has focus, if any. */
  activeDocument(): vscode.TextDocument | undefined {
    return this.activeEditor()?.document;
  }

  /**
   * Has a visible editor on `document` draw Mermaid diagrams, for the export. Resolves to
   * undefined if no editor can, or none answers in time; null entries are diagrams that failed.
   */
  drawDiagrams(
    document: vscode.TextDocument,
    sources: string[],
  ): Promise<(string | null)[] | undefined> {
    return this.requestEditor(document, (editor, id) =>
      editor.post({ type: 'drawDiagrams', id, sources }),
    );
  }

  /**
   * Has a visible editor on `document` syntax-highlight fenced code blocks, for the export.
   * Resolves to undefined if no editor can, or none answers in time.
   */
  highlightCode(
    document: vscode.TextDocument,
    blocks: CodeBlockInput[],
  ): Promise<(string | null)[] | undefined> {
    return this.requestEditor(document, (editor, id) =>
      editor.post({ type: 'highlightCode', id, blocks }),
    );
  }

  private async requestEditor<T>(
    document: vscode.TextDocument,
    send: (editor: OpenEditor, id: number) => void,
  ): Promise<T | undefined> {
    const open = [...this.editors].filter(
      (editor) => editor.document === document && editor.panel.visible,
    );
    const editor = open.find((candidate) => candidate.panel.active) ?? open[0];
    if (!editor) {
      return undefined;
    }
    const id = this.nextRequestId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.webviewRequests.delete(id);
        resolve(undefined);
      }, DIAGRAM_TIMEOUT_MS);
      this.webviewRequests.set(id, {
        editor,
        timer,
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value as T | undefined);
        },
      });
      send(editor, id);
    });
  }

  private resolveRequest(id: number, value: unknown): void {
    const req = this.webviewRequests.get(id);
    if (req) {
      this.webviewRequests.delete(id);
      req.resolve(value);
    }
  }

  private updateStatusBar(): void {
    if (!this.statusBarItem) return;
    const editor = this.activeEditor();
    if (!editor) {
      this.statusBarItem.hide();
      return;
    }
    const words = countWords(editor.document.getText());
    this.statusBarItem.text =
      words === 1 ? vscode.l10n.t('1 word') : vscode.l10n.t('{0} words', words);
    this.statusBarItem.show();
  }

  private activeEditor(): OpenEditor | undefined {
    return [...this.editors].find((editor) => editor.panel.active);
  }

  private initialMode(): Mode {
    const remembered = this.workspaceState.get<Mode>(MODE_KEY);
    if (remembered && MODES.includes(remembered)) {
      return remembered;
    }
    return vscode.workspace.getConfiguration('mdEditor').get<Mode>('defaultMode', 'live');
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const webview = panel.webview;
    const distUri = vscode.Uri.joinPath(this.extensionUri, 'dist');
    const documentFolder = vscode.Uri.joinPath(document.uri, '..');
    // Images may sit next to the document or anywhere in the workspace.
    webview.options = {
      enableScripts: true,
      localResourceRoots: [
        distUri,
        documentFolder,
        ...(vscode.workspace.workspaceFolders ?? []).map((folder) => folder.uri),
      ],
    };
    webview.html = this.getHtml(webview, distUri);

    const post = (message: HostMessage) => void webview.postMessage(message);
    const sync = new DocumentSync(document, {
      applyEdit: (changes) => vscode.workspace.applyEdit(toWorkspaceEdit(document.uri, changes)),
      post,
      executeCommand: (command) => void vscode.commands.executeCommand(command),
    });

    const editor: OpenEditor = {
      panel,
      document,
      post,
      async chooseImage() {
        const image = await pickImage(documentFolder);
        if (image) {
          post({ type: 'imageSaved', id: 0, ...image });
        }
      },
      mode: this.initialMode(),
      pendingLine: this.pendingReveals.get(document.uri.toString()),
    };
    this.pendingReveals.delete(document.uri.toString());
    this.editors.add(editor);
    this.updateStatusBar();

    const gitBase = new GitBaseWatcher(document.uri, (text) => post({ type: 'gitBase', text }));
    const subscriptions = [
      gitBase,
      panel.onDidChangeViewState(() => this.updateStatusBar()),
      webview.onDidReceiveMessage((message: unknown) => {
        if (!isWebviewMessage(message)) {
          return;
        }
        if (message.type === 'setMode') {
          editor.mode = message.mode;
          void this.workspaceState.update(MODE_KEY, message.mode);
          return;
        }
        if (message.type === 'openLink') {
          void this.openLink(document, message.href, editor);
          return;
        }
        if (message.type === 'diagrams') {
          this.resolveRequest(message.id, message.svgs);
          return;
        }
        if (message.type === 'highlightedCode') {
          this.resolveRequest(message.id, message.html);
          return;
        }
        if (message.type === 'export') {
          const command = message.format === 'pdf' ? 'mdEditor.exportPdf' : 'mdEditor.exportHtml';
          void vscode.commands.executeCommand(command);
          return;
        }
        if (message.type === 'chooseImage') {
          void editor.chooseImage();
          return;
        }
        if (message.type === 'pasteImage') {
          void saveImage(documentFolder, message).then((path) => {
            if (path) {
              post({ type: 'imageSaved', id: message.id, path });
            }
          });
          return;
        }
        if (message.type === 'ready') {
          post({ type: 'mode', mode: editor.mode });
          post({ type: 'settings', settings: readSettings(webview, documentFolder) });
        }
        void sync.handleMessage(message);
        if (message.type === 'ready') {
          void gitBase.refresh(true);
        }
        if (message.type === 'ready' && editor.pendingLine !== undefined) {
          // `init` has just been posted, so this arrives after it.
          post({ type: 'revealLine', line: editor.pendingLine });
          editor.pendingLine = undefined;
        }
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        // Events with no content changes only report a dirty-state change.
        if (event.document === document && event.contentChanges.length > 0) {
          sync.onDocumentChanged();
          if (editor.panel.active) this.updateStatusBar();
        }
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('mdEditor')) {
          post({ type: 'settings', settings: readSettings(webview, documentFolder) });
        }
      }),
    ];
    panel.onDidDispose(() => {
      this.editors.delete(editor);
      this.updateStatusBar();
      subscriptions.forEach((s) => s.dispose());
      for (const [id, req] of this.webviewRequests) {
        if (req.editor === editor) {
          clearTimeout(req.timer);
          this.webviewRequests.delete(id);
          req.resolve(undefined);
        }
      }
    });
  }

  private getHtml(webview: vscode.Webview, distUri: vscode.Uri): string {
    const nonce = getNonce();
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'webview.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(distUri, 'webview.css'));
    const csp = [
      `default-src 'none'`,
      `img-src ${webview.cspSource} https: data:`,
      // Inline styles are needed by CodeMirror, KaTeX and Mermaid; scripts stay locked to the nonce.
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');
    // The translations of the webview's text (webview/l10n.ts), none for English.
    const l10nBundle = escapeAttribute(JSON.stringify(vscode.l10n.bundle ?? {}));

    return `<!DOCTYPE html>
<html lang="${escapeAttribute(vscode.env.language)}">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link href="${styleUri}" rel="stylesheet">
  <title>Markdown Minimal Diff Editor</title>
</head>
<body data-l10n="${l10nBundle}">
  <div id="toolbar"></div>
  <div id="editor"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  /** Opens a Ctrl/Cmd+clicked link: web links in the browser, file links in VS Code. */
  private async openLink(
    document: vscode.TextDocument,
    href: string,
    editor: OpenEditor,
  ): Promise<void> {
    const documentUri = document.uri;
    const target = classifyLink(href);
    if (!target) {
      void vscode.window.showWarningMessage(
        vscode.l10n.t("This link type can't be opened: {0}", href),
      );
      return;
    }
    switch (target.kind) {
      case 'external':
        await vscode.env.openExternal(vscode.Uri.parse(target.url));
        return;
      case 'file': {
        let uri: vscode.Uri;
        if (/^[a-zA-Z]:[\\/]/.test(target.path)) {
          uri = vscode.Uri.file(target.path);
        } else if (target.path.startsWith('/')) {
          // Absolute links are relative to the workspace folder, as on GitHub.
          const root = vscode.workspace.getWorkspaceFolder(documentUri)?.uri;
          uri = root
            ? vscode.Uri.joinPath(root, target.path)
            : vscode.Uri.joinPath(documentUri, '..', target.path);
        } else {
          uri = vscode.Uri.joinPath(documentUri, '..', target.path);
        }

        // Relative link to an anchor in the current file: scroll in-place.
        if (uri.toString() === documentUri.toString()) {
          if (target.fragment) {
            const heading = findAnchor(findHeadings(document.getText()), target.fragment);
            if (heading) {
              editor.post({ type: 'revealLine', line: heading.line });
            }
          }
          return;
        }

        // Target file already open in one of our editors: reveal it and jump to anchor if present.
        const open = [...this.editors].find(
          (candidate) => candidate.document.uri.toString() === uri.toString(),
        );
        if (open) {
          const heading = target.fragment
            ? findAnchor(findHeadings(open.document.getText()), target.fragment)
            : undefined;
          if (heading) {
            if (open.panel.visible) {
              open.post({ type: 'revealLine', line: heading.line });
            } else {
              // A hidden page is reloaded when shown, and would lose a message sent now.
              open.pendingLine = heading.line;
            }
          }
          open.panel.reveal();
          return;
        }

        if (target.fragment) {
          try {
            const targetDoc = await vscode.workspace.openTextDocument(uri);
            const heading = findAnchor(findHeadings(targetDoc.getText()), target.fragment);
            if (heading) {
              // Open it in this editor, which scrolls to the line once its page has loaded.
              this.pendingReveals.set(uri.toString(), heading.line);
              await vscode.commands.executeCommand(
                'vscode.openWith',
                uri,
                MdEditorProvider.viewType,
              );
              return;
            }
          } catch {
            // Target document could not be read; open normally.
          }
        }
        await vscode.commands.executeCommand('vscode.open', uri);
        return;
      }
      case 'anchor': {
        const heading = findAnchor(findHeadings(document.getText()), target.fragment);
        if (heading) {
          editor.post({ type: 'revealLine', line: heading.line });
        }
        return;
      }
    }
  }
}

function escapeAttribute(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function readSettings(webview: vscode.Webview, documentFolder: vscode.Uri): EditorSettings {
  const config = vscode.workspace.getConfiguration('mdEditor');
  return {
    proseFontFamily: config.get<string>('proseFontFamily', ''),
    baseUri: webview.asWebviewUri(documentFolder).toString(),
    renderHtml: config.get<boolean>('renderHtml', false),
    customCss: config.get<string>('customCss', '').slice(0, MAX_CUSTOM_CSS),
  };
}

function toWorkspaceEdit(uri: vscode.Uri, changes: readonly TextChange[]): vscode.WorkspaceEdit {
  const edit = new vscode.WorkspaceEdit();
  for (const { range, text } of changes) {
    edit.replace(
      uri,
      new vscode.Range(
        range.start.line,
        range.start.character,
        range.end.line,
        range.end.character,
      ),
      text,
    );
  }
  return edit;
}
