/* eslint-disable @typescript-eslint/explicit-function-return-type -- mock factories */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionProfileService } from "../../services/ConnectionProfileService";
import type { ConnectionProfile } from "../../types";

type Providers = Record<string, Record<string, unknown>[]>;

const mocks = vi.hoisted(() => ({
  settings: {},
  secrets: new Map<string, string>(),
  update: vi.fn(),
  showError: vi.fn(),
}));

vi.mock("vscode", () => ({
  Disposable: class {},
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
  workspace: {
    getConfiguration: () => ({
      // VS Code merges the providers, and takes each list from the most specific file
      get: () => ({
        ...(mocks.settings["1"] as Providers),
        ...(mocks.settings["2"] as Providers),
      }),
      inspect: () => ({
        globalValue: Object.freeze(mocks.settings["1"]),
        workspaceValue: Object.freeze(mocks.settings["2"]),
      }),
      update: mocks.update,
    }),
  },
}));
vi.mock("../../providers/editors", () => ({ BaseEditorProvider: undefined }));
vi.mock("../../services/connection", () => ({ ConnectionService: undefined }));
vi.mock("../../services/extensions", () => ({
  MssqlExtensionService: undefined,
}));
vi.mock("../../services/OutputService", () => ({ OutputService: undefined }));
vi.mock("../../services", () => ({
  getContext: () => ({
    secrets: {
      get: async (key: string) => mocks.secrets.get(key),
      store: async (key: string, value: string) =>
        void mocks.secrets.set(key, value),
    },
  }),
  getService: () => ({
    onDidChangeActiveConnection: vi.fn(),
    showError: mocks.showError,
  }),
}));

const local = { name: "local", host: "pc", port: 1433, username: "sa" };

describe("saved connections", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.settings = {};
    mocks.secrets.clear();
    mocks.update.mockImplementation(
      async (_: string, value: unknown, target: number) =>
        void (mocks.settings[target] = value),
    );
  });

  it("loads the password that was saved for the server and user", async () => {
    mocks.settings = {
      1: { PostgreSQL: [local] },
      2: { SqlServer: [local, { ...local, username: "other" }] },
    };
    const service = new ConnectionProfileService();
    await service.savePassword({ ...local, provider: "SqlServer" }, "secret");

    expect(
      (await service.loadProfiles()).map(({ provider, username, password }) => [
        provider,
        username,
        password,
      ]),
    ).toEqual([
      ["PostgreSQL", "sa", undefined],
      ["SqlServer", "sa", "secret"],
      ["SqlServer", "other", undefined],
    ]);
  });

  it("loads all options of a connection", async () => {
    const options = {
      database: "shop",
      serverSPN: "MSSQLSvc/pc",
      authentication: "Active Directory Interactive",
      tenantId: "tenant",
      trustServerCertificate: true,
    };
    mocks.settings = {
      1: { SqlServer: [{ ...local, ...options, encrypt: "Strict" }] },
    };

    expect(await new ConnectionProfileService().loadProfiles()).toEqual([
      { ...local, ...options, encrypt: "Strict", provider: "SqlServer" },
    ]);
  });

  it("saves what was found out only for that connection", async () => {
    const other = { ...local, name: "other" };
    mocks.settings = { 1: { SqlServer: [local, other], PostgreSQL: [local] } };
    await new ConnectionProfileService().updateSaved(
      { ...local, provider: "SqlServer" } as ConnectionProfile,
      { tenantId: "found" },
    );

    expect(mocks.settings["1"]).toEqual({
      SqlServer: [{ ...local, tenantId: "found" }, other],
      PostgreSQL: [local],
    });
  });

  it("reports settings that can't be changed", async () => {
    mocks.settings = { 1: { SqlServer: [local] } };
    mocks.update.mockRejectedValue(new Error("read-only"));
    await new ConnectionProfileService().updateSaved(
      { ...local, provider: "SqlServer" } as ConnectionProfile,
      { tenantId: "found" },
    );

    expect(mocks.showError).toHaveBeenCalledWith(
      expect.stringContaining("read-only"),
    );
  });
});
