/* eslint-disable @typescript-eslint/explicit-function-return-type -- mock factories */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConnectionProfileService } from "../../services/ConnectionProfileService";
import { ConnectionWizard } from "../../services/ConnectionWizard";
import type { OutputService } from "../../services/OutputService";

const mocks = vi.hoisted(() => ({
  picks: [] as string[],
  inputs: [] as (string | undefined)[],
  update: vi.fn(),
  log: vi.fn(),
  answer: undefined as string | undefined,
}));

vi.mock("vscode", () => ({
  Disposable: class {},
  ConfigurationTarget: { Global: 1 },
  ProgressLocation: {},
  window: {
    withProgress: (_: unknown, task: () => unknown) => task(),
    showWarningMessage: async () => mocks.answer,
    showQuickPick: async (items: { label: string }[]) => {
      const label = mocks.picks.shift();
      return items.find((item) => item.label === label);
    },
    showInputBox: async (options: { validateInput?: (v: string) => unknown }) => {
      const value = mocks.inputs.shift();
      if (value !== undefined) {
        expect(options.validateInput?.(value) ?? null).toBeNull();
      }
      return value;
    },
  },
  workspace: {
    getConfiguration: () => ({ get: () => ({}), update: mocks.update }),
  },
}));
vi.mock("../../services/connection/ConnectionService", () => ({
  ConnectionService: undefined,
}));
vi.mock("../../services/index", () => ({
  getService: () => ({
    testConnection: async () => {
      throw new Error("database is asleep");
    },
    dispose: vi.fn(),
  }),
}));

const savePassword = vi.fn();
const createWizard = () =>
  new ConnectionWizard(
    {
      loadProfiles: async () => [],
      savePassword,
    } as unknown as ConnectionProfileService,
    {
      showInfo: vi.fn(),
      showError: vi.fn(),
      writeToOutput: mocks.log,
    } as unknown as OutputService,
  );
const run = (
  signIn: string | undefined,
  inputs: (string | undefined)[],
  test = "No",
) => {
  mocks.picks = ["SQL Server", ...(signIn ? [signIn] : []), test];
  mocks.inputs = ["mine", "server", "1433", "shop", ...inputs];
  return createWizard().showWizard();
};
const entry = { name: "mine", host: "server", port: 1433, database: "shop" };

describe("ConnectionWizard sign-in for SQL Server", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["Windows account", [], { authentication: "Integrated Security" }],
    [
      "Microsoft Entra",
      ["me@example.com"],
      {
        authentication: "Active Directory Interactive",
        username: "me@example.com",
      },
    ],
    [
      "Microsoft Entra",
      [""],
      { authentication: "Active Directory Interactive" },
    ],
    [
      "Microsoft Entra Default",
      [],
      { authentication: "Active Directory Default" },
    ],
  ])("saves %s without asking for a password", async (signIn, inputs, saved) => {
    await run(signIn, inputs);

    expect(mocks.inputs).toEqual([]);
    expect(mocks.update).toHaveBeenCalledWith(
      "providers",
      { SqlServer: [{ ...entry, ...saved }] },
      1,
    );
    expect(savePassword).not.toHaveBeenCalled();
  });

  it("keeps the password of a SQL login out of the settings", async () => {
    await run("SQL login", ["sa", " secret "]);

    expect(mocks.update).toHaveBeenCalledWith(
      "providers",
      {
        SqlServer: [
          { ...entry, authentication: "Sql Password", username: "sa" },
        ],
      },
      1,
    );
    expect(savePassword).toHaveBeenCalledWith(
      expect.objectContaining({ host: "server", username: "sa" }),
      " secret ",
    );
  });

  it.each([
    ["Save Anyway", 1],
    ["Cancel", 0],
    [undefined, 0], // closed
  ])("after a failed test and %s, saves %i times", async (answer, saves) => {
    mocks.answer = answer;
    await run("Windows account", [], "Yes");

    expect(mocks.update).toHaveBeenCalledTimes(saves);
    expect(mocks.log).toHaveBeenCalledExactlyOnceWith(
      "Connection test failed: database is asleep",
      "WARNING",
    );
  });

  it("saves that a PostgreSQL server needs SSL", async () => {
    mocks.picks = ["PostgreSQL", "SSL", "No"];
    mocks.inputs = ["mine", "server", "5432", "shop", ""];
    await createWizard().showWizard();

    expect(mocks.update).toHaveBeenCalledWith(
      "providers",
      { PostgreSQL: [{ ...entry, port: 5432, ssl: true }] },
      1,
    );
  });

  it.each([
    ["at the password", "SQL login", ["sa", undefined]],
    ["at the username", "SQL login", [undefined]],
    ["at the email", "Microsoft Entra", [undefined]],
  ])("saves nothing when cancelled %s", async (_, signIn, inputs) => {
    expect(await run(signIn, inputs)).toBeUndefined();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
