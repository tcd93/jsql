import { EventEmitter } from "events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  PostgresService,
  resultTypes,
} from "../../services/connection/providers/PostgresService";
import {
  DatabaseProvider,
  type PostgreSqlConnectionProfile,
} from "../../types/ConnectionProfile";

const mocks = vi.hoisted(() => ({
  configs: [] as { ssl?: unknown }[],
  connect: vi.fn(),
  cancelMessages: [] as unknown[][],
  askToTrustServer: vi.fn(),
  forgetPassword: vi.fn(),
}));

vi.mock("vscode", () => ({}));
vi.mock("pg", async (importOriginal) => ({
  ...(await importOriginal<typeof import("pg")>()),
  Pool: class {
    on = vi.fn();
    end = vi.fn();
    connect = mocks.connect;
    constructor(config: { ssl?: unknown }) {
      mocks.configs.push(config);
    }
  },
  Connection: class extends EventEmitter {
    connect(): void {
      this.emit("connect");
    }
    cancel(...key: unknown[]): void {
      mocks.cancelMessages.push(key);
      this.emit("end");
    }
  },
}));
vi.mock("../../services/index", () => ({
  ConnectionProfileService: undefined,
  getService: (): unknown => ({ forgetPassword: mocks.forgetPassword }),
}));
vi.mock("../../services/connection/askToTrustServer", () => ({
  askToTrustServer: mocks.askToTrustServer,
}));
vi.mock("../../services/connection/index", () => ({
  ConnectionService: class {
    getConnectionName(profile: { name: string }): string {
      return profile.name;
    }
  },
}));

const profile: PostgreSqlConnectionProfile = {
  name: "shop",
  provider: DatabaseProvider.PostgreSQL,
  host: "server",
  port: 5432,
  username: "me",
  password: "secret",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.configs = [];
  mocks.cancelMessages = [];
  mocks.connect.mockResolvedValue({ release: vi.fn() });
});

describe("PostgreSQL connection", () => {
  it("only encrypts, and then verifies the server, with ssl", async () => {
    await new PostgresService().createConnectionPool(profile);
    await new PostgresService().createConnectionPool({ ...profile, ssl: true });

    expect(mocks.configs.map(({ ssl }) => ssl)).toEqual([
      undefined,
      { rejectUnauthorized: true },
    ]);
  });

  it("connects without verifying only after the user trusts the server", async () => {
    const untrusted = Object.assign(new Error("self-signed"), {
      code: "DEPTH_ZERO_SELF_SIGNED_CERT",
    });
    mocks.connect.mockRejectedValue(untrusted);
    const own = { ...profile, ssl: true };
    await expect(
      new PostgresService().createConnectionPool(own),
    ).rejects.toBe(untrusted);

    mocks.connect.mockRejectedValueOnce(untrusted);
    mocks.connect.mockResolvedValue({ release: vi.fn() });
    mocks.askToTrustServer.mockImplementation(async (trusted) => {
      trusted.trustServerCertificate = true;
      return true;
    });
    await new PostgresService().createConnectionPool(own);

    expect(mocks.configs.at(-1)?.ssl).toEqual({ rejectUnauthorized: false });
  });

  it.each([
    ["wrong", { message: "authentication failed", code: "28P01" }, 1],
    ["missing", { message: "SASL: x: client password must be a string" }, 1],
    ["not the problem", { message: "timeout expired" }, 0],
  ])("forgets the password when it is %s", async (_, error, times) => {
    mocks.connect.mockRejectedValue(Object.assign(new Error(), error));

    await expect(
      new PostgresService().createConnectionPool(profile),
    ).rejects.toThrow();
    expect(mocks.forgetPassword).toHaveBeenCalledTimes(times);
  });
});

describe("PostgreSQL query", () => {
  const start = async (): Promise<{
    stream: EventEmitter;
    client: EventEmitter;
    release: ReturnType<typeof vi.fn>;
    cancel: CallableFunction;
    callbacks: Record<string, ReturnType<typeof vi.fn>>;
  }> => {
    const stream = new EventEmitter();
    const release = vi.fn();
    const callbacks = {
      onSchema: vi.fn(),
      onData: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
      onInfo: vi.fn(),
    };
    const service = new PostgresService();
    await service.createConnectionPool(profile);
    const client = Object.assign(new EventEmitter(), {
      release,
      processID: 42,
      secretKey: 7,
      query: () => stream,
    });
    mocks.connect.mockResolvedValue(client);
    const cancel = await service.executeStreamingQuery(
      "id",
      "select 1",
      profile,
      callbacks,
    );
    return { stream, client, release, cancel, callbacks };
  };

  it("stops the query on the server when cancelled, and drops its connection once", async () => {
    const { stream, release, cancel, callbacks } = await start();
    cancel();
    cancel();
    stream.emit("error", new Error("terminated"));

    expect(mocks.cancelMessages).toEqual([[42, 7]]);
    expect(release).toHaveBeenCalledExactlyOnceWith(true);
    expect(callbacks.onError).not.toHaveBeenCalled();
  });

  it("sends rows that arrive together at once, and ignores a cancel after the end", async () => {
    const { stream, release, cancel, callbacks } = await start();
    stream.emit("data", [1]);
    stream.emit("data", [2]);
    stream.emit("end");
    cancel();

    expect(callbacks.onData).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ rows: [[1], [2]], totalRowsSoFar: 2 }),
    );
    expect(callbacks.onComplete).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(mocks.cancelMessages).toEqual([]);
  });

  it("fails once when the connection is lost", async () => {
    const { client, release, callbacks } = await start();
    client.on("error", vi.fn()); // the pool's own
    client.emit("error", new Error("Connection terminated"));
    client.emit("error", new Error("write EPIPE"));

    expect(callbacks.onError).toHaveBeenCalledExactlyOnceWith(
      "Connection terminated",
    );
    expect(release).toHaveBeenCalledOnce();
  });
});

describe("PostgreSQL result types", () => {
  it.each([
    ["jsonb", 3802, '{"a": [1, 2]}'],
    ["int4 array", 1007, "{1,2}"],
    ["date", 1082, "2025-02-20"],
    ["timestamp", 1114, "2025-02-20 14:35:12.123456"],
    ["int8", 20, "9007199254740993"],
  ])("keeps the text of %s", (_name, id, text) => {
    expect(resultTypes.getTypeParser(id)(text)).toBe(text);
  });

  it("parses numbers and booleans", () => {
    expect(resultTypes.getTypeParser(23)("7")).toBe(7);
    expect(resultTypes.getTypeParser(16)("t")).toBe(true);
  });
});
