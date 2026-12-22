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
}));

vi.mock("vscode", () => ({
  Disposable: class {},
  EventEmitter: class {
    event = vi.fn();
    fire = vi.fn();
  },
  commands: { executeCommand: mocks.executeCommand },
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
  port: 1433,
};
const selection = {} as vscode.Selection;
const context = { uri: {} } as vscode.TextDocument;

describe("ExecuteStreamingQueryHandler", () => {
  const invoke = vi.fn();
  const highlightQuery = vi.fn();
  const createConnectionPool = vi.fn();
  const executeStreamingQuery = vi.fn();
  const abort = vi.fn(async () => undefined);
  let manager: QueryStateManager;

  const run = (): Promise<void> =>
    new ExecuteStreamingQueryHandlerImpl(
      {} as vscode.ExtensionContext,
    ).executeStreamingQuery("q", "select 1", context, selection, profile);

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
    mocks.services.set(services.OutputService, { writeToOutput: vi.fn() });
    mocks.services.set(services.StatusBarService, {});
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
});
