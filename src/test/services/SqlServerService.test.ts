/* eslint-disable @typescript-eslint/explicit-function-return-type -- mock factories */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SqlServerService } from "../../services/connection/providers/SqlServerService";
import type { StreamingCallbacks } from "../../types";
import {
  DatabaseProvider,
  type SqlServerConnectionProfile,
} from "../../types/ConnectionProfile";

const mocks = vi.hoisted(() => ({
  sendRequest: vi.fn(),
  showInputBox: vi.fn(),
  showWarningMessage: vi.fn(),
  saveTrust: vi.fn(),
  settings: {},
}));

vi.mock("vscode", () => ({
  Disposable: class {},
  authentication: {},
  workspace: {
    getConfiguration: () => ({
      get: (name: string, fallback: unknown) => mocks.settings[name] ?? fallback,
    }),
  },
  window: {
    showInputBox: mocks.showInputBox,
    showWarningMessage: mocks.showWarningMessage,
  },
}));
vi.mock("../../services/index", () => ({
  getContext: () => ({ extensionPath: "" }),
  getService: () => ({ saveTrust: mocks.saveTrust }),
  ConnectionProfileService: undefined,
  OutputService: class {},
}));
vi.mock("../../services/connection/index", () => ({
  ConnectionService: class {
    getConnectionName(profile: { name: string }): string {
      return profile.name;
    }
  },
}));
vi.mock("../../services/connection/bridge/SqlServerBridgeClient", () => ({
  SqlServerBridgeClient: class {
    on = vi.fn();
    sendRequest = mocks.sendRequest;
  },
}));

const profile: SqlServerConnectionProfile = {
  name: "server",
  provider: DatabaseProvider.SqlServer,
  host: "server",
  port: 1433,
  username: "sa",
  authentication: "Sql Password",
};

describe("SqlServerService password prompt", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.sendRequest.mockResolvedValue({ $type: "createConnection" });
    mocks.showInputBox.mockResolvedValue("secret");
  });

  it("asks once for concurrent and later connections", async () => {
    const service = new SqlServerService();
    await Promise.all([
      service.createConnectionPool(profile),
      service.createConnectionPool(profile),
    ]);
    await service.createConnectionPool(profile);

    expect(mocks.showInputBox).toHaveBeenCalledOnce();
    expect(mocks.sendRequest).toHaveBeenLastCalledWith(
      "createConnection",
      expect.objectContaining({ password: "secret" }),
    );
  });

  it("asks again after a failed login or a dismissed prompt", async () => {
    const service = new SqlServerService();
    mocks.sendRequest.mockResolvedValueOnce({
      $type: "createConnection",
      error: { message: "Login failed" },
    });
    await expect(service.createConnectionPool(profile)).rejects.toThrow(
      "Login failed",
    );
    mocks.showInputBox.mockResolvedValueOnce(undefined);
    await expect(service.createConnectionPool(profile)).rejects.toThrow(
      "password is required",
    );
    await service.createConnectionPool(profile);

    expect(mocks.showInputBox).toHaveBeenCalledTimes(3);
  });

  it("does not ask when the profile has a password or uses Windows login", async () => {
    const service = new SqlServerService();
    await service.createConnectionPool({ ...profile, password: "own" });
    await service.createConnectionPool({
      ...profile,
      authentication: "Integrated Security",
    });

    expect(mocks.showInputBox).not.toHaveBeenCalled();
  });
});

describe("SqlServerService multiple queries", () => {
  it("opens another connection when the setting changes", async () => {
    vi.resetAllMocks();
    mocks.sendRequest.mockResolvedValue({ $type: "createConnection" });
    const service = new SqlServerService();
    const own = { ...profile, password: "own" };
    await service.createConnectionPool(own);
    mocks.settings = { multipleActiveResultSets: true };
    await service.createConnectionPool(own);
    mocks.settings = {};

    expect(
      mocks.sendRequest.mock.calls.map(([, params]) => [
        params.connectionName,
        params.multipleActiveResultSets,
      ]),
    ).toEqual([
      ["server", false],
      ["server-mars", true],
    ]);
  });
});

describe("SqlServerService certificate", () => {
  const own = { ...profile, password: "own" };
  const untrusted = {
    $type: "createConnection",
    error: { code: "UNTRUSTED_CERTIFICATE", message: "not trusted" },
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.sendRequest.mockImplementation(async (_, params) =>
      params.trustServerCertificate ? { $type: "createConnection" } : untrusted,
    );
  });

  it("connects without verifying only after the user trusts the server", async () => {
    mocks.showWarningMessage.mockResolvedValue("Trust This Server");
    const trusted = { ...own };
    await new SqlServerService().createConnectionPool(trusted);

    expect(trusted.trustServerCertificate).toBe(true);
    expect(mocks.saveTrust).toHaveBeenCalledExactlyOnceWith(trusted);
  });

  it("does not connect when the user declines", async () => {
    await expect(
      new SqlServerService().createConnectionPool({ ...own }),
    ).rejects.toThrow("not trusted");
    expect(mocks.sendRequest).toHaveBeenCalledOnce();
    expect(mocks.saveTrust).not.toHaveBeenCalled();
  });

  it("does not offer it for strict encryption, which always verifies", async () => {
    await expect(
      new SqlServerService().createConnectionPool({ ...own, encrypt: "Strict" }),
    ).rejects.toThrow("not trusted");
    expect(mocks.showWarningMessage).not.toHaveBeenCalled();
  });
});

describe("SqlServerService streaming", () => {
  const onError = vi.fn();
  const execute = (service: SqlServerService): Promise<CallableFunction> =>
    service.executeStreamingQuery("q", "select 1", profile, {
      onError,
    } as unknown as StreamingCallbacks);

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.showInputBox.mockResolvedValue("secret");
  });

  it.each([
    ["the bridge stops", () => Promise.reject(new Error("terminated"))],
    [
      "the bridge can't be used",
      () => Promise.resolve({ error: { message: "terminated" } }),
    ],
  ])("ends the query when %s", async (_, respond) => {
    mocks.sendRequest.mockImplementation((method: string) =>
      method === "executeStreamingQuery"
        ? respond()
        : Promise.resolve({ $type: "createConnection" }),
    );
    await execute(new SqlServerService());

    await vi.waitFor(() =>
      expect(onError).toHaveBeenCalledExactlyOnceWith("terminated"),
    );
  });

  it("does not report an error for a cancelled query", async () => {
    let stop = (_: Error): void => undefined;
    mocks.sendRequest.mockImplementation((method: string) =>
      method === "executeStreamingQuery"
        ? new Promise((_, reject) => (stop = reject))
        : Promise.resolve({ $type: "createConnection" }),
    );
    const abort = await execute(new SqlServerService());
    await abort();
    stop(new Error("terminated"));
    await new Promise((resolve) => setTimeout(resolve));

    expect(onError).not.toHaveBeenCalled();
  });
});
