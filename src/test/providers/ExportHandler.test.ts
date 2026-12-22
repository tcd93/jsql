import { beforeEach, describe, expect, it, vi } from "vitest";
import { ExportHandlerImpl } from "../../providers/handlers/ExportHandler";
import type { MessageService } from "../../services/MessageService";
import type { OutputService } from "../../services/OutputService";

vi.mock("vscode", () => ({
  Uri: { file: (path: string): unknown => ({ fsPath: path }) },
  window: { showSaveDialog: async (): Promise<undefined> => undefined },
  workspace: {},
}));
vi.mock("../../services/MessageService", () => ({}));
vi.mock("../../services/OutputService", () => ({}));

describe("ExportHandler", () => {
  const invoke = vi.fn();
  const showError = vi.fn();

  beforeEach(() => vi.clearAllMocks());

  it.each(["csv", "excel"] as const)(
    "replies without an error popup when the %s save dialog is cancelled",
    async (format) => {
      const handler = new ExportHandlerImpl(
        { invoke } as unknown as MessageService,
        { showError, writeToOutput: vi.fn() } as unknown as OutputService,
      );
      await handler.handleExportData({
        type: "wv.exportData",
        payload: {
          data: [[1]],
          schema: [{ name: "id", type: "int" }],
          format,
          filename: "export",
        },
      });

      expect(invoke).toHaveBeenCalledOnce();
      expect(invoke.mock.calls[0][0].type).toBe("ext.exportDataError");
      expect(showError).not.toHaveBeenCalled();
    },
  );
});
