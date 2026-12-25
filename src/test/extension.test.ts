import { expect, it, vi } from "vitest";
import type * as vscode from "vscode";
import { activate } from "../extension";

const created = vi.hoisted(() => vi.fn());

vi.mock("vscode", () => ({
  commands: { registerCommand: vi.fn() },
  workspace: { getConfiguration: (): unknown => ({ get: vi.fn() }) },
}));
vi.mock("../providers/editors", () => ({
  BaseEditorProvider: class {},
  CodeMirrorEditorProvider: class {},
  DefaultEditorProvider: class {
    constructor() {
      created();
    }
  },
  ResultPanelProvider: class {},
}));
vi.mock("../services", () => {
  const factories = new Map<unknown, (container: unknown) => unknown>();
  const container = {
    register: (key: unknown, factory: () => unknown): unknown =>
      factories.set(key, factory),
    get: (key: unknown): unknown =>
      factories.get(key)?.(container) ?? { registerHandler: vi.fn() },
  };
  return {
    MessageService: class {},
    SavedResultsService: class {},
    initializeServices: (): unknown => container,
  };
});

it("creates the editor provider at startup, so CodeLenses don't need a connection", () => {
  activate({ subscriptions: [] } as unknown as vscode.ExtensionContext);

  expect(created).toHaveBeenCalledOnce();
});
