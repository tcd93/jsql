import { EventEmitter } from "events";
import { describe, expect, it, vi } from "vitest";
import { SqlServerBridgeClient } from "../../services/connection/bridge/SqlServerBridgeClient";

const mocks = vi.hoisted(() => ({ spawn: vi.fn() }));

vi.mock("child_process", () => ({
  spawn: mocks.spawn,
  spawnSync: (): unknown => ({
    status: 0,
    stdout: "Microsoft.NETCore.App 10.0.0",
  }),
}));
vi.mock("fs", () => ({ existsSync: (): boolean => true }));

const createStream = (): EventEmitter =>
  Object.assign(new EventEmitter(), { setEncoding: vi.fn() });

describe("SqlServerBridgeClient", () => {
  it("waits for the response of a request that is too large to send at once", async () => {
    // What a pipe returns for more than 64 KB
    const write = vi.fn(() => false);
    const stdout = createStream();
    mocks.spawn.mockReturnValue(
      Object.assign(new EventEmitter(), {
        stdin: { write },
        stdout,
        stderr: createStream(),
      }),
    );
    const response = new SqlServerBridgeClient({
      extensionPath: "",
    }).sendRequest("executeQuery", {});
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce());
    stdout.emit(
      "data",
      '{"id":"1","payload":{"$type":"executeQuery"}}\n{"id":"1","done":true}\n',
    );

    await expect(response).resolves.toEqual({ $type: "executeQuery" });
  });
});
