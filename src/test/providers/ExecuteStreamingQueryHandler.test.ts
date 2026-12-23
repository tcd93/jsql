import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import { ExecuteStreamingQueryHandlerImpl } from "../../providers/handlers/ExecuteStreamingQueryHandler";
import { QueryStateManager } from "../../services/QueryStateManager";
import {
  DatabaseProvider,
  type ConnectionProfile,
  type StreamingCallbacks,
} from "../../types";

const mocks = vi.hoisted(() => ({
  services: new Map<unknown, unknown>(),
  executeCommand: vi.fn(),
  showWarningMessage: vi.fn(),
}));

vi.mock("vscode", () => ({
  Disposable: class {},
  EventEmitter: class {
    private readonly listeners = new Set<(event: unknown) => void>();
    event = (listener: (event: unknown) => void): unknown => {
      this.listeners.add(listener);
      return { dispose: () => this.listeners.delete(listener) };
    };
    fire = (event: unknown): void =>
      [...this.listeners].forEach((listener) => listener(event));
  },
  commands: { executeCommand: mocks.executeCommand },
  window: { showWarningMessage: mocks.showWarningMessage },
}));
vi.mock("../../services/index", () => {
  const token = (): unknown => class {};
  return {
    MessageService: token(),
    ConnectionProfileService: token(),
    ConnectionService: token(),
    OutputService: token(),
    StatusBarService: token(),
    QueryHighlightService: token(),
    QueryStateManager: token(),
    getService: (service: unknown): unknown => mocks.services.get(service),
  };
});

const profile: ConnectionProfile = {
  name: "server",
  provider: DatabaseProvider.SqlServer,
  host: "server",
  database: "sales",
  port: 1433,
};
const selection = {} as vscode.Selection;
const context = { uri: {} } as vscode.TextDocument;

describe("ExecuteStreamingQueryHandler", () => {
  const invoke = vi.fn();
  const highlightQuery = vi.fn();
  const createConnectionPool = vi.fn();
  const executeStreamingQuery = vi.fn();
  const showWarning = vi.fn();
  const abort = vi.fn(async () => undefined);
  let manager: QueryStateManager;

  const createHandler = (): ExecuteStreamingQueryHandlerImpl =>
    new ExecuteStreamingQueryHandlerImpl({} as vscode.ExtensionContext);
  const run = (query = "select 1", prefix?: string): Promise<boolean> =>
    createHandler().executeStreamingQuery(
      "q",
      query,
      context,
      selection,
      profile,
      prefix,
    );

  beforeEach(async () => {
    vi.clearAllMocks();
    createConnectionPool.mockResolvedValue(undefined);
    executeStreamingQuery.mockResolvedValue(abort);
    const services = await import("../../services/index");
    mocks.services.set(services.MessageService, { invoke });
    mocks.services.set(services.ConnectionProfileService, {});
    mocks.services.set(services.ConnectionService, {
      createConnectionPool,
      executeStreamingQuery,
    });
    mocks.services.set(services.OutputService, {
      writeToOutput: vi.fn(),
      showWarning,
    });
    mocks.services.set(services.StatusBarService, {
      displayQueryStatus: vi.fn(),
    });
    mocks.services.set(services.QueryHighlightService, {
      showDocument: async () => ({}),
      highlightQuery,
    });
    manager = new QueryStateManager();
    mocks.services.set(services.QueryStateManager, manager);
  });

  it("selects the query and opens its tab before connecting", async () => {
    createConnectionPool.mockImplementation(async () => {
      expect(highlightQuery).toHaveBeenCalledOnce();
      expect(invoke).toHaveBeenCalledWith({
        type: "ext.queryRunningChanged",
        payload: { queryId: "q", query: "select 1", running: true },
      });
    });
    await run();

    expect(executeStreamingQuery).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledOnce();
  });

  it("does not send a query that was cancelled while connecting", async () => {
    createConnectionPool.mockImplementation(async () => {
      manager.cancelQuery("q");
    });
    await run();

    expect(executeStreamingQuery).not.toHaveBeenCalled();
  });

  it("aborts a query that was cancelled while being sent", async () => {
    executeStreamingQuery.mockImplementation(async () => {
      manager.cancelQuery("q");
      return abort;
    });
    await run();

    expect(abort).toHaveBeenCalledOnce();
  });

  it("reuses the first tab and gives further result sets their own", async () => {
    executeStreamingQuery.mockImplementation(
      async (_id, _query, _profile, callbacks: StreamingCallbacks) => {
        callbacks.onSchema([]);
        callbacks.onSchema([]);
        return abort;
      },
    );
    await run();

    const tabIds = invoke.mock.calls
      .map(([message]) => message)
      .filter(({ type }) => type === "ext.streamingQuerySchema")
      .map(({ payload }) => payload.tabId);
    expect(tabIds).toEqual(["q", expect.not.stringMatching(/^q$/)]);
  });

  it("reports a failed connection in the query's tab", async () => {
    createConnectionPool.mockRejectedValue(new Error("Login failed"));
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await run();

    expect(invoke).toHaveBeenLastCalledWith({
      type: "ext.streamingQueryError",
      payload: {
        queryId: "q",
        tabId: "q",
        query: "select 1",
        error: "Login failed",
      },
    });
    expect(manager.isRunning("q")).toBe(false);
  });

  it("sends the prefix without showing it", async () => {
    await run("select @a", "DECLARE @a int;\n");

    expect(executeStreamingQuery.mock.calls[0][1]).toBe(
      "DECLARE @a int;\nselect @a",
    );
    expect(invoke).toHaveBeenCalledWith({
      type: "ext.queryRunningChanged",
      payload: { queryId: "q", query: "select @a", running: true },
    });
  });

  it("asks before running a destructive statement", async () => {
    mocks.showWarningMessage.mockResolvedValue(undefined);

    expect(await run("DROP TABLE orders")).toBe(false);
    expect(mocks.showWarningMessage).toHaveBeenCalledWith(
      "Run DROP TABLE orders on server / sales?",
      { modal: true, detail: "This can't be undone from JSQL." },
      "Run",
    );
    expect(invoke).not.toHaveBeenCalled();
    expect(executeStreamingQuery).not.toHaveBeenCalled();

    mocks.showWarningMessage.mockResolvedValue("Run");
    expect(await run("DROP TABLE orders")).toBe(true);
    expect(executeStreamingQuery).toHaveBeenCalledOnce();
  });

  describe("executeBatches", () => {
    const log: string[] = [];
    const runScript = (text: string): Promise<void> =>
      createHandler().executeBatches(text, context, selection, profile);

    beforeEach(() => {
      log.length = 0;
      // Takes a moment for each query, and fails those that contain "bad"
      executeStreamingQuery.mockImplementation(
        async (_id, query: string, _profile, callbacks: StreamingCallbacks) => {
          log.push(`start ${query}`);
          setTimeout(() => {
            log.push(`end ${query}`);
            if (query.includes("bad")) {
              callbacks.onError("Invalid object name");
            } else {
              callbacks.onComplete({ totalRows: 0, totalBatches: 1 });
            }
          }, 5);
          return abort;
        },
      );
    });

    it("waits for each batch before it starts the next one", async () => {
      await runScript("a\nGO\nb\nGO\nc");

      expect(log).toEqual([
        "start a",
        "end a",
        "start b",
        "end b",
        "start c",
        "end c",
      ]);
      expect(showWarning).not.toHaveBeenCalled();
    });

    it("only selects the text and moves the focus for the first batch", async () => {
      await runScript("a\nGO\nb");

      expect(highlightQuery).toHaveBeenCalledOnce();
      expect(
        mocks.executeCommand.mock.calls.filter(([command]) =>
          command.endsWith(".focus"),
        ),
      ).toHaveLength(1);
    });

    it("stops after a batch that failed", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      await runScript("a\nGO\nbad\nGO\nc\nGO\nd");

      expect(log).toEqual(["start a", "end a", "start bad", "end bad"]);
      expect(showWarning).toHaveBeenCalledExactlyOnceWith(
        "Batch 2 of 4 failed, so the 2 batches after it did not run",
      );
    });

    it("does not warn when nothing was left to run", async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      await runScript("a\nGO\nbad");

      expect(showWarning).not.toHaveBeenCalled();
    });

    it("stops after a batch that was cancelled", async () => {
      executeStreamingQuery.mockImplementation(async (id: string) => {
        setTimeout(() => manager.cancelQuery(id), 5);
        return abort;
      });
      await runScript("a\nGO\nb");

      expect(executeStreamingQuery).toHaveBeenCalledOnce();
      expect(abort).toHaveBeenCalledOnce();
      expect(showWarning).toHaveBeenCalledExactlyOnceWith(
        "Batch 1 of 2 was cancelled, so the batch after it did not run",
      );
    });

    it("stops when the user declines a batch", async () => {
      mocks.showWarningMessage.mockResolvedValue(undefined);
      await runScript("a\nGO\nDROP TABLE t\nGO\nb");

      expect(log).toEqual(["start a", "end a"]);
    });
  });
});
