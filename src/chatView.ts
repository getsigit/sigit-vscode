import { randomBytes } from "crypto";
import * as path from "path";
import * as vscode from "vscode";
import { AcpClient, PermissionRequest, PermissionResponse, SessionUpdate } from "./acp/client";
import { defaultAgentKey, listAgents, permissionMode, resolveAgent } from "./agents";

/**
 * The siGit chat webview. Owns a single AcpClient at a time, streams agent
 * output into the webview, and bridges file reads/writes and permission
 * requests back to VS Code.
 */
export class ChatViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = "sigit.chat";

  private view: vscode.WebviewView | undefined;
  private client: AcpClient | undefined;
  private activeAgentKey: string;
  private starting: Promise<void> | undefined;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.activeAgentKey = defaultAgentKey();
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, "media")]
    };
    webviewView.webview.html = this.getHtml(webviewView.webview);

    webviewView.webview.onDidReceiveMessage((message) => {
      switch (message?.type) {
        case "prompt":
          void this.handlePrompt(String(message.text ?? ""));
          break;
        case "cancel":
          this.client?.cancel();
          break;
        case "ready":
          this.postStatus(`Agent: ${this.activeAgentKey}`);
          break;
        default:
          break;
      }
    });

    webviewView.onDidDispose(() => {
      this.disposeClient();
      this.view = undefined;
    });
  }

  reveal(): void {
    this.view?.show?.(true);
  }

  /** The key of the agent currently backing this view. */
  get currentAgentKey(): string {
    return this.activeAgentKey;
  }

  /** Start a fresh session, discarding any existing client. */
  async newSession(): Promise<void> {
    this.disposeClient();
    this.post({ type: "clear" });
    await this.ensureClient();
    this.postStatus("New session started");
  }

  /** Restart the active agent process. */
  async restart(): Promise<void> {
    this.disposeClient();
    this.postStatus("Restarting agent…");
    await this.ensureClient();
    this.postStatus(`Agent restarted: ${this.activeAgentKey}`);
  }

  /** Pick a configured agent — or browse the registry — and switch to it. */
  async selectAgent(): Promise<void> {
    const browse = "$(cloud-download) Browse registry…";
    const agents = listAgents();
    const picked = await vscode.window.showQuickPick(
      [
        ...agents.map((agent) => ({
          label: agent.name,
          description: agent.key,
          detail: `${agent.command} ${agent.args.join(" ")}`.trim(),
          key: agent.key
        })),
        { label: browse, description: "", detail: "Discover and install ACP agents", key: undefined }
      ],
      { placeHolder: "Select an ACP agent" }
    );
    if (!picked) {
      return;
    }
    if (picked.key === undefined) {
      await vscode.commands.executeCommand("sigit.browseRegistry");
      return;
    }
    await this.useAgent(picked.key);
  }

  /** Switch the active agent to `key`, restarting the session. */
  async useAgent(key: string): Promise<void> {
    this.activeAgentKey = key;
    this.disposeClient();
    this.post({ type: "clear" });
    await this.ensureClient();
    this.postStatus(`Agent: ${resolveAgent(key).name}`);
  }

  private async handlePrompt(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) {
      return;
    }
    try {
      await this.ensureClient();
    } catch (err) {
      this.reportAgentError(err as Error, resolveAgent(this.activeAgentKey).command);
      return;
    }
    if (!this.client) {
      this.postError("No agent available.");
      return;
    }
    this.post({ type: "user", text: trimmed });
    this.post({ type: "busy", busy: true });
    try {
      const stopReason = await this.client.prompt(trimmed);
      this.post({ type: "turnEnd", stopReason });
    } catch (err) {
      this.postError(`Prompt failed: ${(err as Error).message}`);
    } finally {
      this.post({ type: "busy", busy: false });
    }
  }

  /** Spawn the active agent and open a session if not already running. */
  private ensureClient(): Promise<void> {
    if (this.client) {
      return Promise.resolve();
    }
    if (this.starting) {
      return this.starting;
    }
    this.starting = this.startClient().finally(() => {
      this.starting = undefined;
    });
    return this.starting;
  }

  private async startClient(): Promise<void> {
    const agent = resolveAgent(this.activeAgentKey);
    this.activeAgentKey = agent.key;
    const cwd = this.workspaceFolder();

    const client = new AcpClient({
      requestPermission: (request) => this.handlePermission(request),
      readTextFile: (params) => this.readFile(params),
      writeTextFile: (params) => this.writeFile(params)
    });

    client.on("update", (update: SessionUpdate) => this.handleUpdate(update));
    client.on("stderr", (chunk: string) => this.post({ type: "log", text: chunk }));
    client.on("error", (err: Error) => this.reportAgentError(err, agent.command));
    client.on("exit", (code: number | null) => {
      this.postStatus(`Agent exited${code === null ? "" : ` (code ${code})`}`);
      if (this.client === client) {
        this.client = undefined;
      }
    });

    try {
      client.spawn({ command: agent.command, args: agent.args, cwd, env: agent.env });
      await client.initialize(cwd);
    } catch (err) {
      client.dispose();
      throw err;
    }

    this.client = client;
    this.postStatus(`Connected to ${agent.name}`);
  }

  private handleUpdate(update: SessionUpdate): void {
    const inner = update.update;
    if (!inner || typeof inner.sessionUpdate !== "string") {
      return;
    }
    switch (inner.sessionUpdate) {
      case "agent_message_chunk":
        this.post({ type: "assistant", text: this.contentText(inner.content) });
        break;
      case "agent_thought_chunk":
        this.post({ type: "thought", text: this.contentText(inner.content) });
        break;
      case "tool_call":
      case "tool_call_update":
        this.post({
          type: "tool",
          // May be undefined on an update; the webview keeps the prior label
          // and only mutates status/progress in that case.
          title: (inner.title as string | undefined) ?? (inner.kind as string | undefined),
          status: (inner.status as string) ?? "",
          toolCallId: inner.toolCallId as string | undefined
        });
        break;
      default:
        break;
    }
  }

  private async handlePermission(request: PermissionRequest): Promise<PermissionResponse> {
    const mode = permissionMode();
    const options = request.options ?? [];
    // Classify by the ACP `kind` field; the option *name* is agent-controlled
    // free text ("Allow now" would otherwise match /no/), so it is only a
    // word-bounded fallback for agents that omit `kind`.
    const byKind = (kinds: string[]) => options.find((o) => o.kind !== undefined && kinds.includes(o.kind));
    const byName = (re: RegExp) => options.find((o) => re.test(o.name ?? o.optionId));
    const allowOption = byKind(["allow_once", "allow_always"]) ?? byName(/\b(allow|yes|approve)\b/i);
    const denyOption = byKind(["reject_once", "reject_always"]) ?? byName(/\b(deny|no|reject|cancel)\b/i);

    if (mode === "allow" && allowOption) {
      return { outcome: { outcome: "selected", optionId: allowOption.optionId } };
    }
    if (mode === "deny") {
      return denyOption
        ? { outcome: { outcome: "selected", optionId: denyOption.optionId } }
        : { outcome: { outcome: "cancelled" } };
    }

    // prompt mode → ask the user
    const label = this.permissionLabel(request);
    if (options.length > 0) {
      const choice = await vscode.window.showInformationMessage(
        label,
        { modal: true },
        ...options.map((o) => o.name ?? o.optionId)
      );
      if (!choice) {
        return { outcome: { outcome: "cancelled" } };
      }
      const selected = options.find((o) => (o.name ?? o.optionId) === choice);
      return selected
        ? { outcome: { outcome: "selected", optionId: selected.optionId } }
        : { outcome: { outcome: "cancelled" } };
    }

    const choice = await vscode.window.showInformationMessage(
      label,
      { modal: true },
      "Allow",
      "Deny"
    );
    if (choice === "Allow" && allowOption) {
      return { outcome: { outcome: "selected", optionId: allowOption.optionId } };
    }
    return { outcome: { outcome: "cancelled" } };
  }

  private permissionLabel(request: PermissionRequest): string {
    const tc = request.toolCall as { title?: string; kind?: string } | undefined;
    const what = tc?.title ?? tc?.kind ?? "perform an action";
    return `The agent wants to ${what}. Allow?`;
  }

  private async readFile(params: { path: string; line?: number; limit?: number }): Promise<string> {
    const uri = this.resolveUri(params.path);
    await this.ensureFsAccess(uri, "read");
    const bytes = await vscode.workspace.fs.readFile(uri);
    let text = Buffer.from(bytes).toString("utf8");
    const { line, limit } = params;
    if (typeof line === "number" || typeof limit === "number") {
      const lines = text.split("\n");
      const start = typeof line === "number" ? Math.max(0, line - 1) : 0;
      const end = typeof limit === "number" ? start + limit : lines.length;
      text = lines.slice(start, end).join("\n");
    }
    return text;
  }

  private async writeFile(params: { path: string; content: string }): Promise<void> {
    const uri = this.resolveUri(params.path);
    await this.ensureFsAccess(uri, "write");
    await vscode.workspace.fs.writeFile(uri, Buffer.from(params.content, "utf8"));
  }

  /**
   * Confine the agent's fs/* channel to the workspace. These requests carry no
   * ACP permission prompt of their own, so paths outside every workspace
   * folder follow `sigit.permission.mode`: allow silently, deny outright, or
   * ask the user.
   */
  private async ensureFsAccess(uri: vscode.Uri, action: "read" | "write"): Promise<void> {
    if (this.isInWorkspace(uri)) {
      return;
    }
    const mode = permissionMode();
    if (mode === "allow") {
      return;
    }
    if (mode === "prompt") {
      const allow = "Allow";
      const choice = await vscode.window.showWarningMessage(
        `The agent wants to ${action} a file outside the workspace: ${uri.fsPath}`,
        { modal: true },
        allow
      );
      if (choice === allow) {
        return;
      }
    }
    throw new Error(`Access denied: ${action} outside the workspace (${uri.fsPath})`);
  }

  private isInWorkspace(uri: vscode.Uri): boolean {
    const folders = vscode.workspace.workspaceFolders ?? [];
    return folders.some((folder) => {
      const rel = path.relative(folder.uri.fsPath, uri.fsPath);
      return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
    });
  }

  private resolveUri(p: string): vscode.Uri {
    if (p.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(p)) {
      return vscode.Uri.file(p);
    }
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (folder) {
      return vscode.Uri.joinPath(folder.uri, p);
    }
    return vscode.Uri.file(p);
  }

  private workspaceFolder(): string {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? process.cwd();
  }

  private contentText(content: unknown): string {
    if (typeof content === "string") {
      return content;
    }
    if (Array.isArray(content)) {
      return content.map((c) => this.contentText(c)).join("");
    }
    if (content && typeof content === "object") {
      const c = content as { type?: string; text?: string };
      if (typeof c.text === "string") {
        return c.text;
      }
    }
    return "";
  }

  private post(message: Record<string, unknown>): void {
    void this.view?.webview.postMessage(message);
  }

  private postStatus(text: string): void {
    this.post({ type: "status", text });
  }

  private postError(text: string): void {
    this.post({ type: "error", text });
  }

  /**
   * Surface an agent failure in the chat and, for a missing binary, raise a
   * modal with one-click actions (open settings / install docs). ENOENT here
   * almost always means the `command` isn't on the PATH the editor inherited.
   */
  private reportAgentError(err: Error, command: string): void {
    const code = (err as { code?: string }).code;
    const notFound = code === "AGENT_NOT_FOUND" || code === "ENOENT";
    if (notFound) {
      const message =
        `Couldn't launch the "${command}" agent — the executable wasn't found. ` +
        `Install it from sigitcode.com and ensure it's on your PATH, or set an ` +
        `absolute path in the "sigit.agents" setting.`;
      this.postError(message);
      void this.offerAgentSetup(message);
      return;
    }
    this.postError(`Agent error: ${err.message}`);
  }

  private async offerAgentSetup(message: string): Promise<void> {
    const openSettings = "Open Settings";
    const installGuide = "Install Guide";
    const choice = await vscode.window.showErrorMessage(message, openSettings, installGuide);
    if (choice === openSettings) {
      await vscode.commands.executeCommand("workbench.action.openSettings", "sigit.agents");
    } else if (choice === installGuide) {
      await vscode.env.openExternal(vscode.Uri.parse("https://sigitcode.com/"));
    }
  }

  private disposeClient(): void {
    this.client?.dispose();
    this.client = undefined;
  }

  private getHtml(webview: vscode.Webview): string {
    const nonce = getNonce();
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "media", "main.js")
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "media", "main.css")
    );
    const logoUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "media", "icon.png")
    );
    const csp = [
      `default-src 'none'`,
      `img-src ${webview.cspSource}`,
      `style-src ${webview.cspSource}`,
      `script-src 'nonce-${nonce}'`,
      `font-src ${webview.cspSource}`
    ].join("; ");

    return /* html */ `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>siGit Code Chat</title>
</head>
<body>
  <header class="brand">
    <img class="brand-logo" src="${logoUri}" alt="" />
    <span class="brand-name">siGit Code</span>
  </header>
  <div id="messages" class="messages"></div>
  <div id="status" class="status"></div>
  <form id="composer" class="composer">
    <textarea id="input" class="input" rows="2" placeholder="Ask the on-device agent…"></textarea>
    <button id="send" class="send" type="submit">Send</button>
  </form>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function getNonce(): string {
  return randomBytes(16).toString("hex");
}
