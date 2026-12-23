import { SchemaField } from "@src/types";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { appendTabResultData, getTabResultData } from "../store/tabResultDataStore";
import { TabData, useTabStore } from "../store/tabStore";
import {
  handleQueryRunningChanged,
  handleStreamingQueryCompleteMessage,
  handleStreamingQueryErrorMessage,
  handleStreamingQuerySchemaMessage,
} from "./StreamingQueryHandlers";

const query = "select 1";
const queryId = "q";
const schema: SchemaField[] = [{ name: "id", type: "int" }];

const setRunning = (running: boolean): void =>
  handleQueryRunningChanged({
    type: "ext.queryRunningChanged",
    payload: running ? { queryId, query, running } : { queryId, running },
  });
const receiveSchema = (tabId: string): void =>
  handleStreamingQuerySchemaMessage({
    type: "ext.streamingQuerySchema",
    payload: { queryId, tabId, query, schema },
  });
const tabs = (): TabData[] => useTabStore.getState().tabs;

describe("streaming query tabs", () => {
  beforeEach(() => {
    useTabStore.getState().closeAllTabs();
    setRunning(true);
  });

  it("opens a tab at once and fills it with the first result set", () => {
    expect(tabs()).toMatchObject([{ id: queryId, isLoading: true }]);

    receiveSchema(queryId);
    receiveSchema("second");

    expect(tabs()).toMatchObject([
      { id: queryId, schema },
      { id: "second", schema },
    ]);
  });

  it("marks a query cancelled before its first result", () => {
    setRunning(false);

    expect(tabs()).toMatchObject([{ isLoading: false, isCancelled: true }]);
  });

  it("keeps rows that arrived before a cancel", () => {
    receiveSchema(queryId);
    setRunning(false);

    expect(tabs()).toMatchObject([{ isLoading: false, isCancelled: false }]);
  });

  it("shows the last rows as soon as the query ends", () => {
    const onChange = vi.fn();
    getTabResultData(queryId)?.rowsChanged.subscribe(onChange);
    appendTabResultData(queryId, [[1]]);
    expect(onChange).not.toHaveBeenCalled();

    setRunning(false);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("settles queries without a result set in the same tab", () => {
    handleStreamingQueryCompleteMessage({
      type: "ext.streamingQueryComplete",
      payload: {
        queryId,
        query,
        tabId: queryId,
        summary: { totalRows: 0, totalBatches: 0, affectedRows: [3] },
      },
    });
    setRunning(false);

    expect(tabs()).toMatchObject([{ isLoading: false, isCancelled: false }]);
  });

  it("shows an error in the same tab", () => {
    handleStreamingQueryErrorMessage({
      type: "ext.streamingQueryError",
      payload: { queryId, query, tabId: queryId, error: "Login failed" },
    });
    setRunning(false);

    expect(tabs()).toMatchObject([
      { error: "Login failed", isCancelled: false },
    ]);
  });
});
