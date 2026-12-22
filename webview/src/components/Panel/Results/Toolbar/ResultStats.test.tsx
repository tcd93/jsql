import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  handleQueryRunningChanged,
  handleStreamingQueryCompleteMessage,
  handleStreamingQueryDataMessage,
  handleStreamingQuerySchemaMessage,
} from "../../../../handlers/StreamingQueryHandlers";
import { useTabStore } from "../../../../store/tabStore";
import { ResultStats } from "./ResultStats";

const queryId = "q";
const query = "select 1";

const receive = (tabId: string, rows: number, totalRowsSoFar: number): void => {
  handleStreamingQuerySchemaMessage({
    type: "ext.streamingQuerySchema",
    payload: { queryId, tabId, query, schema: [{ name: "id", type: "Int" }] },
  });
  handleStreamingQueryDataMessage({
    type: "ext.streamingQueryData",
    payload: {
      queryId,
      tabId,
      data: {
        rows: Array.from({ length: rows }, (_, id) => [id]),
        batchNumber: 0,
        totalRowsSoFar,
      },
    },
  });
};

const show = (tabId: string): string | null => {
  const container = document.createElement("div");
  act(() => createRoot(container).render(<ResultStats tabId={tabId} />));
  return container.textContent;
};

describe("ResultStats", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers();
    useTabStore.getState().closeAllTabs();
    handleQueryRunningChanged({
      type: "ext.queryRunningChanged",
      payload: { queryId, query, running: true },
    });
    receive(queryId, 1204, 1204);
  });

  it("counts each result set on its own and shows the query's duration", () => {
    receive("second", 1, 1205);
    expect(show("second")).toBe("1 row \u00b7 running\u2026");

    vi.advanceTimersByTime(1500);
    handleStreamingQueryCompleteMessage({
      type: "ext.streamingQueryComplete",
      payload: {
        queryId,
        query,
        tabId: "second",
        summary: { totalRows: 1205, totalBatches: 2, affectedRows: [] },
      },
    });

    expect(show(queryId)).toBe("1,204 rows \u00b7 1.5 s");
    expect(show("second")).toBe("1 row \u00b7 1.5 s");
  });

  it("says when a cancel left the rows incomplete", () => {
    handleQueryRunningChanged({
      type: "ext.queryRunningChanged",
      payload: { queryId, running: false },
    });

    expect(show(queryId)).toBe("1,204 rows \u00b7 cancelled");
  });
});
