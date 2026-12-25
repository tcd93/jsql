import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import { SqlCodeLensProvider } from "../../providers/SqlCodeLensProvider";

const mocks = vi.hoisted(() => ({
  queryStates: new Map<string, unknown>(),
}));

vi.mock("vscode", () => ({
  EventEmitter: class {
    event = vi.fn();
    fire = vi.fn();
  },
  CodeLens: class {
    constructor(public range: unknown) {}
  },
  Range: class {
    constructor(
      public start: number,
      public end: number,
    ) {}
  },
  commands: { registerCommand: vi.fn() },
  workspace: { getConfiguration: (): unknown => ({ get: () => true }) },
}));
vi.mock("../../services", () => {
  const token = (): unknown => class {};
  return {
    StatusBarService: token(),
    ConnectionProfileService: token(),
    ConnectionService: token(),
    OutputService: token(),
    QueryStateManager: token(),
    getService: (): unknown => ({
      isMssqlExtensionAvailable: async () => true,
      queryStates: mocks.queryStates,
    }),
  };
});

const token = {} as vscode.CancellationToken;

const createLenses = async (text: string): Promise<vscode.CodeLens[]> => {
  const provider = new SqlCodeLensProvider(vi.fn(), {
    subscriptions: [],
  } as unknown as vscode.ExtensionContext);
  await Promise.resolve();
  const document = {
    languageId: "sql",
    uri: "file",
    getText: (): string => text,
    positionAt: (offset: number): unknown => {
      const lines = text.slice(0, offset).split("\n");
      return { line: lines.length - 1, offset };
    },
  } as unknown as vscode.TextDocument;
  const lenses = await provider.provideCodeLenses(document, token);
  return lenses.map((lens) => {
    provider.resolveCodeLens(
      lens as Parameters<SqlCodeLensProvider["resolveCodeLens"]>[0],
      token,
    );
    return lens;
  });
};

const titles = (lenses: vscode.CodeLens[]): (string | undefined)[] =>
  lenses.map(({ command }) => command?.title);

describe("SqlCodeLensProvider", () => {
  beforeEach(() => mocks.queryStates.clear());

  it("shows all actions for a query alone on its line", async () => {
    expect(titles(await createLenses("SELECT 1\nFROM t"))).toEqual([
      "▶ Run (Shift+↵)",
      "🔗 Run@DB",
      "🛠️ Custom Connection",
    ]);
  });

  it("numbers the queries on a shared line", async () => {
    const lenses = await createLenses(
      "DECLARE @a int; SELECT 1; SELECT @a; SELECT 3",
    );

    expect(titles(lenses)).toEqual([
      "▶ Run line",
      "▶ 1",
      "▶ 2",
      "▶ 3",
      "🔗 Run@DB",
    ]);
    // VS Code sorts by the start of the range, so it must be the same for all
    expect(new Set(lenses.map(({ range }) => range)).size).toBe(1);
    expect(lenses[0].command?.arguments).toEqual([
      "SELECT 1; SELECT @a; SELECT 3",
      "file",
      16,
      45,
      "DECLARE @a int;\n",
    ]);
    expect(lenses[2].command).toMatchObject({
      tooltip: "SELECT @a;",
      arguments: ["SELECT @a;", "file", 26, 36, "DECLARE @a int;\n"],
    });
  });

  it("turns only the lens of the running query into Cancel", async () => {
    mocks.queryStates.set("q", {
      queryId: "q",
      status: "running",
      selection: {
        isEqual: ({ start }: { start: { offset: number } }) =>
          start.offset === 10,
      },
    });

    expect(titles(await createLenses("SELECT 1; SELECT 2"))).toEqual([
      "▶ Run line",
      "▶ 1",
      "✖ Cancel",
      "🔗 Run@DB",
    ]);
  });
});
