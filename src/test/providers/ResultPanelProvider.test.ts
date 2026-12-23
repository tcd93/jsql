import { expect, it, vi } from "vitest";
import type { ExtensionContext } from "vscode";
import { ResultPanelProvider } from "../../providers/editors/ResultPanelProvider";

const handlers = vi.hoisted(
  () => new Map<string, ((message: unknown) => void)[]>(),
);

vi.mock("vscode", () => ({
  Uri: { joinPath: vi.fn() },
  window: { registerWebviewViewProvider: vi.fn() },
}));
vi.mock("../../services", () => ({
  MessageService: undefined,
  QueryStateManager: undefined,
  SavedResultsService: undefined,
  StatusBarService: undefined,
  getService: (): unknown => ({
    onStateChange: vi.fn(),
    registerHandler: (type: string, handler: () => void) =>
      handlers.set(type, [...(handlers.get(type) ?? []), handler]),
  }),
}));

it("sends each message once after the view is moved", async () => {
  const postMessage = vi.fn();
  const provider = new ResultPanelProvider({
    subscriptions: [],
  } as unknown as ExtensionContext);
  const view = {
    webview: { asWebviewUri: vi.fn(), onDidReceiveMessage: vi.fn(), postMessage },
  } as unknown as Parameters<typeof provider.resolveWebviewView>[0];
  await provider.resolveWebviewView(view, undefined as never, undefined as never);
  await provider.resolveWebviewView(view, undefined as never, undefined as never);

  const message = { type: "ext.streamingQueryData" };
  handlers.get(message.type)?.forEach((handler) => handler(message));
  expect(postMessage).toHaveBeenCalledExactlyOnceWith(message);
});
