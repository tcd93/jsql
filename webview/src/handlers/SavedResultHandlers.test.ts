import type { SavedTab } from "@src/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appendTabResultData,
  getTabResultData,
  getTabResultRows,
} from "../store/tabResultDataStore";
import { useTabStore } from "../store/tabStore";
import {
  handleSavedRows,
  handleSavedRowsEnd,
  handleSavedTabs,
  startSavingResults,
} from "./SavedResultHandlers";

const postMessage = vi.hoisted(() => vi.fn());
vi.mock("../utils/vscode", () => ({
  getVSCodeAPI: (): unknown => ({ postMessage }),
}));

const schema = [{ name: "a", type: "int" }];
const saved = (id: string): SavedTab => ({
  id,
  title: id,
  query: "SELECT 1",
  queryId: id,
  timestamp: 1,
  schema,
  rowCount: 2,
  streamStats: { rows: 2, complete: true },
  groupedColumns: [],
  expandedState: {},
  pinnedColumns: [],
  columnOrder: [],
  columnSizing: {},
  sorting: [],
});
const restore = (...ids: string[]): void =>
  handleSavedTabs({ type: "ext.savedTabs", payload: ids.map(saved) });
const sent = (type: string): unknown[] =>
  postMessage.mock.calls
    .filter(([message]) => message.type === type)
    .map(([message]) => message.payload);

describe("saved results", () => {
  let stop: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    postMessage.mockClear();
    stop = startSavingResults();
  });
  afterEach(() => {
    useTabStore.getState().closeAllTabs();
    stop();
    vi.useRealTimers();
  });

  it("loads the rows of a restored tab only when it is needed", () => {
    restore("a", "b", "c");
    expect(useTabStore.getState().activeTabId).toBe("c");
    expect(sent("wv.loadSavedRows")).toEqual([{ tabId: "c" }]);

    const onChange = vi.fn();
    getTabResultData("c")?.rowsChanged.subscribe(onChange);
    handleSavedRows({
      type: "ext.savedRows",
      payload: { tabId: "c", rows: [[1], [2]] },
    });
    handleSavedRowsEnd({ type: "ext.savedRowsEnd", payload: { tabId: "c" } });
    expect(getTabResultRows("c")).toEqual([[1], [2]]);
    expect(onChange).toHaveBeenCalledOnce();
    expect(useTabStore.getState().getTab("c")).toMatchObject({
      isLoading: false,
      savedRows: undefined,
    });

    useTabStore.getState().setActiveTab("b");
    useTabStore.getState().startComparison("a", "b", ["a"]);
    useTabStore.getState().setActiveTab("c");
    expect(sent("wv.loadSavedRows")).toEqual([
      { tabId: "c" },
      { tabId: "b" },
      { tabId: "a" },
    ]);
  });

  it("does not take the place of a query that already runs", () => {
    useTabStore.getState().addTab("SELECT 1", "new", "new");
    restore("a");

    expect(useTabStore.getState().activeTabId).toBe("new");
    expect(useTabStore.getState().tabs.map(({ id }) => id)).toEqual([
      "a",
      "new",
    ]);
    expect(sent("wv.loadSavedRows")).toEqual([]);
  });

  it("saves a finished result once, and again after a change", () => {
    const { addTab, updateTab } = useTabStore.getState();
    addTab("SELECT 1", "q", "t");
    updateTab("t", { schema });
    appendTabResultData("t", [[1]]);
    vi.runAllTimers();
    expect(sent("wv.saveTab")).toEqual([]);

    updateTab("t", { streamStats: { rows: 1, complete: true } });
    vi.runAllTimers();
    updateTab("t", { isLoading: false });
    vi.runAllTimers();
    expect(sent("wv.saveTab")).toHaveLength(1);
    expect(sent("wv.saveTab")[0]).toMatchObject({ id: "t", rowCount: 1 });

    updateTab("t", { columnSizing: { a_0: 100 } });
    updateTab("t", { columnSizing: { a_0: 110 } });
    vi.runAllTimers();
    expect(sent("wv.saveTab")).toHaveLength(2);
    expect(sent("wv.saveTab")[1]).toMatchObject({ columnSizing: { a_0: 110 } });
  });

  it("deletes the files of closed tabs", () => {
    restore("a", "b");
    useTabStore.getState().closeTab("a");

    expect(sent("wv.deleteSavedTabs")).toEqual([{ tabIds: ["a"] }]);
  });
});
