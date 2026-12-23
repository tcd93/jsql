import { createHash } from "crypto";
import { createReadStream, createWriteStream, mkdirSync } from "fs";
import { access, readdir, readFile, rename, rm, stat, writeFile } from "fs/promises";
import * as path from "path";
import { pipeline } from "stream/promises";
import { createGunzip, createGzip, Gzip } from "zlib";
import * as vscode from "vscode";
import { SavedTab } from "../types";
import {
  getContext,
  getService,
  MessageService,
  OutputService,
  QueryStateManager,
} from "./index";

const TAB_FILE = ".json";
const ROWS_FILE = ".rows.gz";
/** Rows per line of the file, and per message when they are read */
const ROWS_PER_LINE = 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface RowWriter {
  queryId: string;
  file: string;
  gzip: Gzip;
  /** Rows that don't fill a line yet */
  pending: unknown[][];
  written: Promise<void>;
}

/**
 * Keeps results on disk, so that they can be shown again after a restart. Each has two files: the
 * rows, written while they stream in, and everything else about its tab, which changes more often.
 */
export class SavedResultsService extends vscode.Disposable {
  private readonly outputService = getService(OutputService);
  private readonly writers = new Map<string, RowWriter>();
  /** The last change to the files of each tab, so that the next one waits for it */
  private readonly changes = new Map<string, Promise<void>>();

  constructor() {
    super(() => {
      const writers = [...this.writers.values()];
      this.writers.clear();
      writers.forEach(({ gzip }) => gzip.destroy());
    });

    const messageService = getService(MessageService);
    messageService.registerHandler("ext.streamingQuerySchema", ({ payload }) =>
      this.startWriting(payload.tabId, payload.queryId),
    );
    messageService.registerHandler("ext.streamingQueryData", ({ payload }) =>
      this.writeRows(payload.tabId, payload.data.rows),
    );
    getService(QueryStateManager).onStateChange(({ queryId, status }) => {
      if (status !== "running") {
        this.finishWriting(queryId, status === "completed");
      }
    });
  }

  /** The newest results, oldest first. Deletes those over the limit. */
  public async getTabs(): Promise<SavedTab[]> {
    if (!this.isEnabled) {
      console.debug("[SavedResults] Turned off, nothing to load");
      return [];
    }
    const folder = this.getFolder();
    const files = await readdir(folder).catch(() => []);
    const tabs = await Promise.all(
      files
        .filter((file) => file.endsWith(TAB_FILE))
        .map((file) => this.readTab(folder, file)),
    );
    const newestFirst = tabs
      .filter((tab) => tab !== undefined)
      .sort((a, b) => b.timestamp - a.timestamp);
    const limit = Math.max(1, this.getSetting("limit", 10));

    console.debug(
      `[SavedResults] Found ${newestFirst.length} results in ${folder}, limit is ${limit}`,
    );
    this.deleteTabs(newestFirst.slice(limit).map(({ id }) => id));
    await this.deleteUnfinished(folder, files);
    return newestFirst.slice(0, limit).reverse();
  }

  public async readRows(
    tabId: string,
    onRows: (rows: unknown[][]) => void,
  ): Promise<void> {
    const input = createReadStream(this.getFile(tabId, ROWS_FILE));
    const gunzip = createGunzip().setEncoding("utf8");
    input.on("error", (error) => gunzip.destroy(error));
    input.pipe(gunzip);

    let rest = "";
    let rowCount = 0;
    const startTime = Date.now();
    for await (const chunk of gunzip as AsyncIterable<string>) {
      rest += chunk;
      if (chunk.includes("\n")) {
        const lines = rest.split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) {
          const rows: unknown[][] = JSON.parse(line);
          rowCount += rows.length;
          onRows(rows);
        }
      }
    }
    console.debug(
      `[SavedResults] Loaded ${rowCount} rows of ${tabId} in ${Date.now() - startTime} ms`,
    );
  }

  public saveTab(tab: SavedTab): Promise<void> {
    return this.change(tab.id, async () => {
      const file = this.getFile(tab.id, TAB_FILE);
      // Not saved, or deleted while its tab stays open
      if (!this.isEnabled || !(await exists(this.getFile(tab.id, ROWS_FILE)))) {
        console.debug(
          `[SavedResults] Did not save tab ${tab.id}: turned off, or it has no saved rows`,
        );
        return;
      }
      // Never leaves half a file behind
      await writeFile(`${file}.tmp`, JSON.stringify(tab));
      await rename(`${file}.tmp`, file);
      console.debug(`[SavedResults] Saved tab ${tab.id} to ${file}`);
    });
  }

  public deleteTabs(tabIds: string[]): void {
    for (const tabId of tabIds) {
      this.stopWriting(tabId);
      this.change(tabId, async () => {
        await removeFile(this.getFile(tabId, TAB_FILE));
        await removeFile(this.getFile(tabId, ROWS_FILE));
        console.debug(`[SavedResults] Deleted ${tabId}`);
      });
    }
  }

  /** Deletes the saved results of this project, but not the open tabs */
  public async deleteAll(): Promise<void> {
    const files = await readdir(this.getFolder()).catch(() => []);
    const tabIds = files
      .filter((file) => file.endsWith(ROWS_FILE))
      .map((file) => file.slice(0, -ROWS_FILE.length));
    if (tabIds.length === 0) {
      this.outputService.showInfo("There are no saved results");
      return;
    }
    const answer = await vscode.window.showWarningMessage(
      `Delete ${tabIds.length} saved result${tabIds.length > 1 ? "s" : ""} of this project?`,
      { modal: true, detail: "Open result tabs stay until VS Code closes." },
      "Delete",
    );
    if (answer === "Delete") {
      this.deleteTabs(tabIds);
    }
  }

  private get isEnabled(): boolean {
    return this.getSetting("enabled", true);
  }

  private getSetting<T>(name: string, defaultValue: T): T {
    return vscode.workspace
      .getConfiguration("jSql.saveResults")
      .get(name, defaultValue);
  }

  private getFolder(): string {
    const location = this.getSetting("location", "").trim();
    if (path.isAbsolute(location)) {
      const project =
        vscode.workspace.workspaceFile ??
        vscode.workspace.workspaceFolders?.[0]?.uri;
      return path.join(
        location,
        project
          ? `${path.basename(project.path)}-${createHash("sha256").update(project.toString()).digest("hex").slice(0, 8)}`
          : "no-folder",
      );
    }
    if (location) {
      this.outputService.writeToOutput(
        `jSql.saveResults.location must be a full path, using the default instead of "${location}"`,
        "WARNING",
      );
    }
    const { storageUri, globalStorageUri } = getContext();
    return path.join((storageUri ?? globalStorageUri).fsPath, "results");
  }

  private getFile(tabId: string, extension: string): string {
    // Comes from the webview, and must not lead to another folder
    if (!/^[\w-]+$/.test(tabId)) {
      throw new Error(`Invalid tab id ${tabId}`);
    }
    return path.join(this.getFolder(), tabId + extension);
  }

  private async readTab(
    folder: string,
    file: string,
  ): Promise<SavedTab | undefined> {
    try {
      const tab: SavedTab = JSON.parse(
        await readFile(path.join(folder, file), "utf8"),
      );
      return tab.id + TAB_FILE === file && (await exists(this.getFile(tab.id, ROWS_FILE)))
        ? tab
        : undefined;
    } catch (error) {
      this.logError(`Could not read ${file}`, error);
      return;
    }
  }

  /** Rows whose query didn't finish. Another window may still be writing, so not the recent ones. */
  private async deleteUnfinished(
    folder: string,
    files: string[],
  ): Promise<void> {
    const saved = new Set(files);
    const unfinished = files.filter(
      (file) =>
        file.endsWith(ROWS_FILE) &&
        !saved.has(file.slice(0, -ROWS_FILE.length) + TAB_FILE),
    );
    await Promise.all(
      unfinished.map(async (file) => {
        const info = await stat(path.join(folder, file)).catch(() => undefined);
        if (info && Date.now() - info.mtimeMs > DAY_MS) {
          await removeFile(path.join(folder, file));
        }
      }),
    );
  }

  private startWriting(tabId: string, queryId: string): void {
    if (!this.isEnabled) {
      return;
    }
    try {
      const file = this.getFile(tabId, ROWS_FILE);
      mkdirSync(path.dirname(file), { recursive: true });
      const gzip = createGzip();
      const written = pipeline(gzip, createWriteStream(file));
      written.catch((error) => {
        // Also ends here when it is stopped on purpose
        if (this.writers.delete(tabId)) {
          this.logError("Could not save a result", error);
          // Without its rows, the tab is not saved either
          this.change(tabId, () => removeFile(file));
        }
      });
      console.debug(`[SavedResults] Writing rows of ${tabId} to ${file}`);
      this.writers.set(tabId, { queryId, file, gzip, pending: [], written });
    } catch (error) {
      this.logError("Could not save a result", error);
    }
  }

  private writeRows(tabId: string, rows: unknown[][]): void {
    const writer = this.writers.get(tabId);
    if (!writer) {
      return;
    }
    for (const row of rows) {
      writer.pending.push(row);
    }
    if (writer.pending.length >= ROWS_PER_LINE) {
      this.flush(writer);
    }
  }

  private flush(writer: RowWriter): void {
    if (writer.pending.length > 0) {
      writer.gzip.write(`${JSON.stringify(writer.pending)}\n`);
      writer.pending = [];
    }
  }

  private finishWriting(queryId: string, isComplete: boolean): void {
    for (const [tabId, writer] of this.writers) {
      if (writer.queryId !== queryId) {
        continue;
      }
      if (!isComplete) {
        this.stopWriting(tabId);
        continue;
      }
      this.flush(writer);
      writer.gzip.end();
      this.change(tabId, async () => {
        await writer.written.then(
          () => console.debug(`[SavedResults] Wrote all rows of ${tabId}`),
          () => undefined,
        );
        this.writers.delete(tabId);
      });
    }
  }

  private stopWriting(tabId: string): void {
    const writer = this.writers.get(tabId);
    if (writer) {
      this.writers.delete(tabId);
      writer.gzip.destroy();
      this.change(tabId, async () => {
        await writer.written.catch(() => undefined);
        await removeFile(writer.file);
        console.debug(`[SavedResults] Dropped unfinished rows of ${tabId}`);
      });
    }
  }

  private change(tabId: string, action: () => Promise<void>): Promise<void> {
    const next = (this.changes.get(tabId) ?? Promise.resolve())
      .then(action)
      .catch((error) => this.logError("Could not change a saved result", error))
      .then(() => {
        if (this.changes.get(tabId) === next) {
          this.changes.delete(tabId);
        }
      });
    this.changes.set(tabId, next);
    return next;
  }

  private logError(message: string, error: unknown): void {
    this.outputService.writeToOutput(
      `${message}: ${error instanceof Error ? error.message : String(error)}`,
      "ERROR",
    );
  }
}

const exists = (file: string): Promise<boolean> =>
  access(file).then(
    () => true,
    () => false,
  );

/** Tries again if the file is still in use, which prevents deleting it on Windows */
const removeFile = (file: string): Promise<void> =>
  rm(file, { force: true, maxRetries: 5, retryDelay: 100 });
