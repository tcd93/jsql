/* eslint-disable @typescript-eslint/explicit-function-return-type -- mock factories */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MssqlExtensionService } from "../../services/extensions/MssqlExtensionService";
import type { SqlServerConnectionProfile } from "../../types";

type Listener<T> = (value: T) => void;

const state = vi.hoisted(() => ({
  connectionId: undefined as string | undefined,
  consent: true,
  options: "",
  savedEncrypt: undefined as string | undefined,
  editor: { document: { languageId: "sql" } },
  mssqlChanged: [] as (() => Promise<void>)[],
  editorChanged: [] as ((editor: unknown) => void)[],
  cancelled: [] as (() => void)[],
  onConnect: async (): Promise<void> => {},
  showWarningMessage: vi.fn(),
  output: { writeToOutput: vi.fn(), showError: vi.fn() },
}));

vi.mock("vscode", () => {
  const subscribe =
    <T>(listeners: Listener<T>[]) =>
    (listener: Listener<T>) => {
      listeners.push(listener);
      return {
        dispose: () => void listeners.splice(listeners.indexOf(listener), 1),
      };
    };
  class EventEmitter<T> {
    private readonly listeners: Listener<T>[] = [];
    event = subscribe(this.listeners);
    fire = (value: T): void => [...this.listeners].forEach((l) => l(value));
    dispose = (): void => {};
  }
  const api = {
    authenticationProviderId: "mssql-shared-connections",
    getActiveEditorConnectionId: async () => state.connectionId,
    getConnectionString: async () =>
      `Data Source=server;Initial Catalog=db;User ID=sa${state.options}`,
    onDidChangeActiveEditorConnection: subscribe(state.mssqlChanged),
  };
  return {
    Disposable: class {},
    EventEmitter,
    ProgressLocation: { Notification: 15 },
    extensions: {
      getExtension: () => ({
        isActive: true,
        exports: { getSharedConnectionsApi: () => api },
      }),
    },
    authentication: {
      getSession: async (
        _id: string,
        _scopes: string[],
        options: { createIfNone?: boolean },
      ) => {
        state.consent ||= Boolean(options.createIfNone);
        return state.consent ? { accessToken: "token" } : undefined;
      },
    },
    commands: { executeCommand: async () => void state.onConnect() },
    window: {
      get activeTextEditor() {
        return state.editor;
      },
      onDidChangeActiveTextEditor: subscribe(state.editorChanged),
      showWarningMessage: state.showWarningMessage,
      withProgress: (
        _options: unknown,
        task: (progress: unknown, token: unknown) => unknown,
      ) =>
        task(undefined, {
          onCancellationRequested: subscribe(state.cancelled as never),
        }),
    },
    workspace: {
      getConfiguration: () => ({
        get: (key: string, fallback: unknown) =>
          key === "connections"
            ? [{ id: "a", encrypt: state.savedEncrypt }]
            : fallback,
      }),
    },
  };
});
vi.mock("../../services/OutputService", () => ({ OutputService: class {} }));
vi.mock("../../services", () => ({ getService: () => state.output }));

const mssqlReports = async (id: string | undefined): Promise<void> => {
  state.connectionId = id;
  await Promise.all(state.mssqlChanged.map((listener) => listener()));
};

describe("MssqlExtensionService", () => {
  let service: MssqlExtensionService;

  beforeEach(async () => {
    vi.clearAllMocks();
    state.connectionId = undefined;
    state.consent = true;
    state.options = "";
    state.savedEncrypt = undefined;
    state.mssqlChanged.length = 0;
    state.editorChanged.length = 0;
    state.cancelled.length = 0;
    state.onConnect = async () => {};
    service = new MssqlExtensionService();
    await service.isExtensionAvailable();
  });

  it("waits through the disconnect that precedes a reconnect", async () => {
    state.onConnect = async () => {
      await mssqlReports(undefined);
      await mssqlReports("a");
    };

    expect((await service.showConnectionPopup())?.host).toBe("server");
  });

  it.each([
    [";Encrypt=True", undefined, "Mandatory"],
    [";Encrypt=Strict", undefined, "Strict"],
    [";Encrypt=False", "Mandatory", "Optional"],
    ["", "Strict", "Strict"],
    ["", undefined, undefined],
  ])("reads encryption from %j and the saved %s", async (options, saved, expected) => {
    state.options = options;
    state.savedEncrypt = saved;
    state.onConnect = () => mssqlReports("a");

    expect((await service.showConnectionPopup())?.encrypt).toBe(expected);
  });

  it.each([
    ["the user cancels", () => state.cancelled.forEach((cancel) => cancel())],
    [
      "the user moves to another editor",
      () =>
        [...state.editorChanged].forEach((changed) =>
          changed({ document: {} }),
        ),
    ],
  ])("stops waiting when %s", async (_name, act) => {
    const choice = service.showConnectionPopup();
    await vi.waitFor(() => expect(state.cancelled).toHaveLength(1));
    act();
    await mssqlReports("a");

    expect(await choice).toBeUndefined();
    expect(state.editorChanged).toHaveLength(0);
  });

  it("drops an abandoned choice when another one starts", async () => {
    const abandoned = service.showConnectionPopup();
    await vi.waitFor(() => expect(state.cancelled).toHaveLength(1));
    state.onConnect = () => mssqlReports("a");

    expect(await service.showConnectionPopup()).toBeDefined();
    expect(await abandoned).toBeUndefined();
  });

  it("warns once when consent is missing and recovers when it is granted", async () => {
    const published: (SqlServerConnectionProfile | undefined)[] = [];
    service.onDidChangeActiveConnection((profile) => published.push(profile));
    state.consent = false;
    let answer: (choice: string) => void = () => {};
    state.showWarningMessage.mockReturnValue(
      new Promise((resolve) => (answer = resolve)),
    );

    await mssqlReports("a");
    await mssqlReports("a");
    expect(state.showWarningMessage).toHaveBeenCalledOnce();
    expect(published).toEqual([undefined, undefined]);

    answer("Allow Access");
    await vi.waitFor(() => expect(published.at(-1)?.host).toBe("server"));
  });
});
