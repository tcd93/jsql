import {
  SavedRowsEndMessage,
  SavedRowsMessage,
  SavedTab,
  SavedTabsMessage,
  WebviewToExtensionMessage,
} from "@src/types";
import {
  appendTabResultData,
  flushTabResultData,
} from "../store/tabResultDataStore";
import { getRowCount, TabData, useTabStore } from "../store/tabStore";
import { getVSCodeAPI } from "../utils/vscode";

const SAVE_DELAY_MS = 500;

/** What was last saved about each tab, as JSON */
const savedTabs = new Map<string, string>();

/** Rows that are being loaded, shown at once because the grid sorts all its rows after each batch */
const loadingRows = new Map<string, unknown[][][]>();

const post = (message: WebviewToExtensionMessage): void =>
  getVSCodeAPI().postMessage(message);

/** Only finished results with a grid are saved */
const toSavedTab = (tab: TabData): SavedTab | undefined =>
  tab.schema.length > 0 && tab.streamStats?.complete && !tab.error
    ? {
        id: tab.id,
        title: tab.title,
        query: tab.query,
        queryId: tab.queryId,
        timestamp: tab.timestamp,
        schema: tab.schema,
        rowCount: getRowCount(tab),
        streamStats: tab.streamStats,
        groupedColumns: tab.groupedColumns,
        expandedState: tab.expandedState,
        pinnedColumns: tab.pinnedColumns,
        columnOrder: tab.columnOrder,
        columnSizing: tab.columnSizing,
        sorting: tab.sorting,
      }
    : undefined;

const saveChangedTabs = (): void => {
  for (const tab of useTabStore.getState().tabs) {
    const savedTab = toSavedTab(tab);
    const json = JSON.stringify(savedTab);
    if (savedTab && json !== savedTabs.get(tab.id)) {
      savedTabs.set(tab.id, json);
      post({ type: "wv.saveTab", payload: savedTab });
    }
  }
};

/** Loads the rows of the saved results that are shown or compared */
const loadNeededRows = (): void => {
  const { tabs, activeTabId, comparison, updateTab } = useTabStore.getState();
  tabs
    .filter(
      ({ id, savedRows }) =>
        savedRows === "pending" &&
        [activeTabId, comparison?.baseTabId, comparison?.tabId].includes(id),
    )
    .forEach(({ id }) => {
      updateTab(id, { savedRows: "loading", isLoading: true });
      post({ type: "wv.loadSavedRows", payload: { tabId: id } });
    });
};

export const handleSavedTabs = ({ payload }: SavedTabsMessage): void => {
  useTabStore.getState().restoreTabs(payload);
};

export const handleSavedRows = ({
  payload: { tabId, rows },
}: SavedRowsMessage): void => {
  loadingRows.set(tabId, [...(loadingRows.get(tabId) ?? []), rows]);
};

export const handleSavedRowsEnd = ({
  payload: { tabId, error },
}: SavedRowsEndMessage): void => {
  const rows = loadingRows.get(tabId)?.flat() ?? [];
  loadingRows.delete(tabId);
  // Its tab may be closed meanwhile
  if (!useTabStore.getState().getTab(tabId)) {
    return;
  }
  if (!error) {
    appendTabResultData(tabId, rows);
    flushTabResultData(tabId);
  }
  useTabStore
    .getState()
    .updateTab(tabId, { savedRows: undefined, isLoading: false, error });
};

/** Brings back the saved results, and keeps them up to date with the tabs from then on */
export const startSavingResults = (): (() => void) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unsubscribe = useTabStore.subscribe(({ tabs }, previous) => {
    if (tabs !== previous.tabs) {
      const closedTabIds = previous.tabs
        .map(({ id }) => id)
        .filter((id) => !tabs.some((tab) => tab.id === id));
      if (closedTabIds.length > 0) {
        closedTabIds.forEach((id) => savedTabs.delete(id));
        post({
          type: "wv.deleteSavedTabs",
          payload: { tabIds: closedTabIds },
        });
      }
      // Resizing a column, for example, makes many changes
      clearTimeout(timer);
      timer = setTimeout(saveChangedTabs, SAVE_DELAY_MS);
    }
    loadNeededRows();
  });
  post({ type: "wv.getSavedTabs", payload: undefined });

  return (): void => {
    clearTimeout(timer);
    unsubscribe();
  };
};
