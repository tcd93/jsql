import { mkdtemp, readdir, rm, truncate, utimes, writeFile } from "fs/promises";
import { tmpdir } from "os";
import * as path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SavedResultsService } from "../../services/SavedResultsService";
import type { SavedTab } from "../../types";

const mocks = vi.hoisted(() => ({
  settings: {},
  folder: "",
  handlers: new Map<string, (message: unknown) => void>(),
  onStateChange: undefined as unknown as (state: unknown) => void,
  writeToOutput: vi.fn(),
  showWarningMessage: vi.fn(),
}));

vi.mock("vscode", () => ({
  Disposable: class {
    constructor(public readonly dispose: () => void) {}
  },
  window: { showWarningMessage: mocks.showWarningMessage },
  workspace: {
    getConfiguration: (): unknown => ({
      get: (name: string, defaultValue: unknown): unknown =>
        mocks.settings[name] ?? defaultValue,
    }),
    workspaceFolders: [
      { uri: { path: "/code/shop", toString: (): string => "file:///code/shop" } },
    ],
  },
}));
vi.mock("../../services/index", () => ({
  MessageService: undefined,
  OutputService: undefined,
  QueryStateManager: undefined,
  getContext: (): unknown => ({ storageUri: { fsPath: mocks.folder } }),
  getService: (): unknown => ({
    registerHandler: (type: string, handler: (message: unknown) => void) =>
      mocks.handlers.set(type, handler),
    onStateChange: (listener: (state: unknown) => void) =>
      (mocks.onStateChange = listener),
    writeToOutput: mocks.writeToOutput,
    showInfo: vi.fn(),
  }),
}));

const createTab = (id: string, timestamp = 0): SavedTab => ({
  id,
  title: `Tab ${id}`,
  query: "SELECT 1",
  queryId: id,
  timestamp,
  schema: [{ name: "a", type: "int" }],
  rowCount: 1,
  streamStats: { rows: 1, complete: true },
  groupedColumns: [],
  expandedState: {},
  pinnedColumns: ["a"],
  columnOrder: [],
  columnSizing: { a_0: 120 },
  sorting: [{ id: "a_0", desc: true }],
});

describe("SavedResultsService", () => {
  let service: SavedResultsService;
  const results = (): string => path.join(mocks.folder, "results");
  const files = async (folder = results()): Promise<string[]> =>
    (await readdir(folder).catch(() => [])).sort();

  const stream = (
    tabId: string,
    batches: unknown[][][],
    status = "completed",
    queryId = tabId,
  ): void => {
    mocks.handlers.get("ext.streamingQuerySchema")?.({
      payload: { tabId, queryId },
    });
    batches.forEach((rows) =>
      mocks.handlers.get("ext.streamingQueryData")?.({
        payload: { tabId, data: { rows } },
      }),
    );
    mocks.onStateChange({ queryId, status });
  };
  const save = async (id: string, timestamp?: number): Promise<void> => {
    stream(id, [[[1]]]);
    await service.saveTab(createTab(id, timestamp));
  };
  const load = async (tabId: string): Promise<unknown[][]> => {
    const rows: unknown[][] = [];
    await service.readRows(tabId, (batch) => rows.push(...batch));
    return rows;
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.settings = {};
    mocks.folder = await mkdtemp(path.join(tmpdir(), "jsql-"));
    service = new SavedResultsService();
  });
  afterEach(() => rm(mocks.folder, { recursive: true, force: true }));

  it("brings back a tab and its rows in another session", async () => {
    const rows = Array.from({ length: 2500 }, (_, id) => [
      id,
      `Đà Nẵng "${id}"\n`,
      null,
      id % 2 === 0,
    ]);
    stream("a", [rows.slice(0, 700), rows.slice(700, 2400), rows.slice(2400)]);
    await service.saveTab(createTab("a"));

    service = new SavedResultsService();
    expect(await service.getTabs()).toEqual([createTab("a")]);
    expect(await load("a")).toEqual(rows);
  });

  it("keeps an empty result", async () => {
    stream("a", []);
    await service.saveTab(createTab("a"));

    expect(await service.getTabs()).toHaveLength(1);
    expect(await load("a")).toEqual([]);
  });

  it("brings back the newest results and deletes the others", async () => {
    mocks.settings["limit"] = 2;
    await save("old", 1);
    await save("newest", 3);
    await save("new", 2);

    expect((await service.getTabs()).map(({ id }) => id)).toEqual([
      "new",
      "newest",
    ]);
    await vi.waitFor(async () =>
      expect(await files()).toEqual([
        "new.json",
        "new.rows.gz",
        "newest.json",
        "newest.rows.gz",
      ]),
    );
  });

  it.each(["cancelled", "error"])(
    "deletes the rows of a query that ended with %s",
    async (status) => {
      stream("a", [[[1]]], status, "q");

      await vi.waitFor(async () => expect(await files()).toEqual([]));
      await service.saveTab(createTab("a"));
      expect(await files()).toEqual([]);
      expect(mocks.writeToOutput).not.toHaveBeenCalled();
    },
  );

  it("deletes the files of a closed tab, also while its rows arrive", async () => {
    await save("a");
    stream("b", [[[1]]], "running");
    service.deleteTabs(["a", "b"]);

    await vi.waitFor(async () => expect(await files()).toEqual([]));
  });

  it("removes leftovers, but not those that another window may still write", async () => {
    await save("a");
    const old = path.join(results(), "old.rows.gz");
    await writeFile(old, "");
    await utimes(old, 0, 0);
    await writeFile(path.join(results(), "recent.rows.gz"), "");
    await writeFile(path.join(results(), "broken.json"), "{");

    expect(await service.getTabs()).toHaveLength(1);
    expect(await files()).toEqual([
      "a.json",
      "a.rows.gz",
      "broken.json",
      "recent.rows.gz",
    ]);
  });

  it("reports rows that can't be read", async () => {
    await save("a");
    await truncate(path.join(results(), "a.rows.gz"), 12);

    await expect(load("a")).rejects.toThrow("unexpected end of file");
    await expect(load("missing")).rejects.toThrow("ENOENT");
    await expect(load("../a")).rejects.toThrow("Invalid tab id");
  });

  it("does nothing when it is turned off", async () => {
    await save("a");
    mocks.settings["enabled"] = false;
    await save("b");

    expect(await service.getTabs()).toEqual([]);
    expect(await files()).toEqual(["a.json", "a.rows.gz"]);
  });

  it("uses a subfolder for the project in another location", async () => {
    mocks.settings["location"] = path.join(mocks.folder, "mine");
    await save("a");

    const [project] = await files(path.join(mocks.folder, "mine"));
    expect(project).toMatch(/^shop-[0-9a-f]{8}$/);
    expect(await service.getTabs()).toHaveLength(1);
  });

  it("deletes all after asking, and only its own files", async () => {
    await save("a");
    await writeFile(path.join(results(), "notes.txt"), "");
    mocks.showWarningMessage.mockResolvedValueOnce(undefined);
    await service.deleteAll();
    expect(await files()).toHaveLength(3);

    mocks.showWarningMessage.mockResolvedValueOnce("Delete");
    await service.deleteAll();
    await vi.waitFor(async () => expect(await files()).toEqual(["notes.txt"]));

    // A later change in its open tab must not bring back half of it
    await service.saveTab(createTab("a"));
    expect(await files()).toEqual(["notes.txt"]);
  });
});
