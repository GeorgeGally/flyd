import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MAX_IMAGE_BYTES } from "../conversation-view/attachment-limits.js";
import { renderMarkdown } from "../conversation-view/markdown.js";
import { csvExceeds, parseCsv, toCsv } from "./csv.js";
import { evaluateFormula } from "./formula.js";
import { calcResult, isCardId, WorkspaceError, WorkspaceStore, widgetOf } from "./store.js";

// The Workspace's own addresses on the view server. Two are open to the board's frame, which has no token:
// the frame's page and its static bundle. Everything that reads or writes George's board needs the view
// token and is called only by the Flyd page itself, never by the frame.

const MAX_SCENE_BYTES = 24 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 400 * 1024 * 1024;
/** A window that has not saved or checked in for this long no longer holds the board. */
export const EDITOR_STALE_MS = 45_000;

const ASSET_TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain; charset=utf-8",
};

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  res.end(JSON.stringify(body));
}

function body(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((done, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    // Too much is read to its end and then refused, so the page gets the refusal and not a dropped connection.
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk); else chunks.length = 0;
    });
    req.on("end", () => (size > limit ? fail(new WorkspaceError(413, "That is too large")) : done(Buffer.concat(chunks))));
    req.on("error", fail);
  });
}

async function jsonBody(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  if (!(req.headers["content-type"] ?? "").startsWith("application/json")) throw new WorkspaceError(415, "expected application/json");
  try {
    const parsed = JSON.parse((await body(req, limit)).toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not a record");
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError(400, "invalid body");
  }
}

/** Where the built board lives: beside the compiled server, or in dist/ when running from source. */
export function workspaceAssetsDir(): string {
  const compiled = dirname(fileURLToPath(import.meta.url));
  // Its own folder, apart from the compiled server modules, so this address serves the bundle and nothing else.
  const built = join(compiled, "..", "workspace-ui");
  return existsSync(join(built, "board.js")) ? built : join(compiled, "..", "..", "dist", "workspace-ui");
}

/**
 * The frame's page. Its policy sandboxes it whoever frames it or opens it directly: scripts run, but with no
 * origin, so it cannot read this server's token, cookies or any other address here. It may load only its own
 * bundle and fonts, and pictures already handed to it as data.
 */
export function framePage(origin: string): { html: string; policy: string } {
  const assets = `${origin}/workspace/assets/`;
  return {
    policy: `sandbox allow-scripts; default-src 'none'; script-src ${assets}; style-src ${assets} 'unsafe-inline'; font-src ${assets} data:; img-src data: blob:; connect-src ${assets} data: blob:; base-uri 'none'; form-action 'none'`,
    html: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Workspace</title>
<link rel="stylesheet" href="/workspace/assets/board.css">
</head>
<body>
<div id="board"></div>
<script src="/workspace/assets/board.js"></script>
</body>
</html>`,
  };
}

export class WorkspaceRoutes {
  private editor: { id: string; seen: number } | null = null;

  constructor(
    private readonly store: WorkspaceStore,
    /** Whether a request carries the view token from this server's own page. */
    private readonly allowed: (req: IncomingMessage) => boolean,
    private readonly now: () => number = Date.now,
    private readonly assets: () => string = workspaceAssetsDir,
  ) {}

  static owns(pathname: string): boolean {
    return pathname.startsWith("/workspace/") || pathname.startsWith("/api/workspace/");
  }

  /** Who may edit: the window that holds the board, or any window once that one has gone quiet. */
  private claim(id: string, take = false): boolean {
    const at = this.now();
    if (!this.editor || this.editor.id === id || take || at - this.editor.seen > EDITOR_STALE_MS) { this.editor = { id, seen: at }; return true; }
    return false;
  }

  private editorOf(value: unknown): string {
    if (typeof value !== "string" || !/^[a-z0-9]{8,40}$/.test(value)) throw new WorkspaceError(400, "This window did not say which it is");
    return value;
  }

  private requireEditor(value: unknown): void {
    if (!this.claim(this.editorOf(value))) throw new WorkspaceError(423, "The board is open for editing in another window");
  }

  async handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    try {
      await this.route(req, res, url);
    } catch (error) {
      if (error instanceof WorkspaceError) json(res, error.status, { error: error.message, ...error.detail });
      else json(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  }

  private async route(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const path = url.pathname;
    const method = req.method ?? "GET";

    if (path === "/workspace/frame") {
      if (method !== "GET") throw new WorkspaceError(405, "method not allowed");
      // The address he reached this server by (already checked to be this machine), so the frame's policy names the same one.
      const page = framePage(`http://${req.headers.host}`);
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": page.policy, "referrer-policy": "no-referrer", "x-content-type-options": "nosniff" });
      res.end(page.html);
      return;
    }
    if (path.startsWith("/workspace/assets/")) {
      if (method !== "GET") throw new WorkspaceError(405, "method not allowed");
      const asset = path.slice("/workspace/assets/".length);
      const root = resolve(this.assets());
      const file = resolve(root, asset);
      const type = ASSET_TYPES[/\.[a-z0-9]+$/.exec(asset)?.[0] ?? ""];
      if (!type || !/^(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+$/.test(asset) || asset.split("/").includes("..") || !file.startsWith(`${root}${sep}`)) throw new WorkspaceError(404, "not found");
      const bytes = await readFile(file).catch(() => null);
      if (!bytes) throw new WorkspaceError(404, existsSync(root) ? "not found" : "The Workspace board is not built; run npm run build");
      // The frame has no origin, and a font or script fetched from nowhere needs this to be let in. The bundle
      // is the same for everyone and holds nothing of George's.
      res.writeHead(200, { "content-type": type, "cache-control": "no-cache", "access-control-allow-origin": "*", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" });
      res.end(bytes);
      return;
    }
    if (path.startsWith("/workspace/")) throw new WorkspaceError(404, "not found");

    // From here on it is George's board: this server's own page, with the view token.
    if (!this.allowed(req)) throw new WorkspaceError(403, "missing or wrong token");

    if (path === "/api/workspace/board" && method === "GET") {
      const id = this.editorOf(url.searchParams.get("window"));
      const editing = this.claim(id, url.searchParams.get("take") === "1");
      json(res, 200, { ...this.store.readBoard(), readOnly: !editing });
      return;
    }
    if (path === "/api/workspace/board" && method === "PUT") {
      const sent = await jsonBody(req, MAX_SCENE_BYTES);
      this.requireEditor(sent.window);
      json(res, 200, this.store.saveBoard({ baseRevision: sent.baseRevision, elements: sent.elements, view: sent.view }));
      return;
    }
    if (path === "/api/workspace/alive" && method === "POST") {
      const sent = await jsonBody(req, 1024);
      json(res, 200, { editing: this.claim(this.editorOf(sent.window)) });
      return;
    }
    const file = /^\/api\/workspace\/files\/([A-Za-z0-9_-]{1,80})$/.exec(path);
    if (file && method === "PUT") {
      this.requireEditor(url.searchParams.get("window"));
      json(res, 200, this.store.putFile(file[1]!, await body(req, MAX_IMAGE_BYTES)));
      return;
    }
    if (file && method === "GET") {
      const kept = this.store.fileBytes(file[1]!);
      if (!kept) throw new WorkspaceError(404, "not found");
      res.writeHead(200, { "content-type": kept.mimeType, "cache-control": "no-store", "x-content-type-options": "nosniff", "content-disposition": "inline", "content-security-policy": "default-src 'none'; sandbox" });
      res.end(kept.bytes);
      return;
    }
    const doc = /^\/api\/workspace\/docs\/([^/]+)$/.exec(path);
    if (doc && isCardId(doc[1]!)) {
      if (method === "GET") {
        const read = this.store.readDoc(doc[1]!);
        if (url.searchParams.get("format") === "md") {
          res.writeHead(200, { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-store", "content-disposition": `attachment; filename="${doc[1]}.md"`, "x-content-type-options": "nosniff" });
          res.end(read.content);
          return;
        }
        json(res, 200, { ...read, html: renderMarkdown(read.content) });
        return;
      }
      if (method === "PUT") {
        const sent = await jsonBody(req, 2 * 1024 * 1024);
        this.requireEditor(sent.window);
        const saved = this.store.saveDoc(doc[1]!, { base: sent.base, content: sent.content });
        // The preview is made here, by the renderer the chat uses: raw HTML is shown as text and unsafe links are dropped.
        json(res, 200, { ...saved, html: renderMarkdown(String(sent.content)) });
        return;
      }
    }
    const widget = /^\/api\/workspace\/widgets\/([^/]+)$/.exec(path);
    if (widget && isCardId(widget[1]!)) {
      const result = (value: ReturnType<typeof widgetOf>) => (value.kind === "calc" ? { result: calcResult(value) } : {});
      if (method === "GET") {
        const read = this.store.readWidget(widget[1]!);
        if (url.searchParams.get("format") === "csv" && read.value.kind === "table") {
          res.writeHead(200, { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store", "content-disposition": `attachment; filename="${widget[1]}.csv"`, "x-content-type-options": "nosniff" });
          res.end(toCsv([read.value.columns, ...read.value.rows]));
          return;
        }
        json(res, 200, { ...read, ...result(read.value) });
        return;
      }
      if (method === "PUT") {
        const sent = await jsonBody(req, 4 * 1024 * 1024);
        this.requireEditor(sent.window);
        const saved = this.store.saveWidget(widget[1]!, { base: sent.base, value: sent.value });
        json(res, 200, { ...saved, ...result(saved.value) });
        return;
      }
    }
    if (path === "/api/workspace/calc" && method === "POST") {
      const sent = await jsonBody(req, 64 * 1024);
      const value = widgetOf({ kind: "calc", variables: sent.variables, formula: sent.formula });
      json(res, 200, value.kind === "calc" ? calcResult(value) : evaluateFormula(""));
      return;
    }
    if (path === "/api/workspace/csv" && method === "POST") {
      const text = (await body(req, 2 * 1024 * 1024)).toString("utf8");
      const rows = parseCsv(text);
      const table = widgetOf({ kind: "table", columns: rows[0] ?? [], rows: rows.slice(1) });
      // Said, not done silently: a table holds 200 rows of 12 columns, 500 characters a cell.
      json(res, 200, { columns: table.kind === "table" ? table.columns : [], rows: table.kind === "table" ? table.rows : [], ...(csvExceeds(text) ? { cut: true } : {}) });
      return;
    }
    if (path === "/api/workspace/export" && method === "GET") {
      const archive = this.store.exportArchive();
      res.writeHead(200, { "content-type": "application/zip", "cache-control": "no-store", "content-disposition": 'attachment; filename="flyd-workspace.zip"', "x-content-type-options": "nosniff" });
      res.end(archive);
      return;
    }
    if (path === "/api/workspace/import" && method === "POST") {
      this.requireEditor(url.searchParams.get("window"));
      json(res, 200, this.store.importArchive(await body(req, MAX_ARCHIVE_BYTES)));
      return;
    }
    throw new WorkspaceError(404, "not found");
  }
}
