import { SavedTab, SchemaField } from "@src/types";
import { generateQueryTitle } from "@src/utils";
import {
  ColumnSizingState,
  ExpandedState,
  SortingState,
} from "@tanstack/react-table";
import { create } from "zustand";
import { useGlobalContextMenuStore } from "./globalContextMenuStore";
import { useSmartDrillStore } from "./smartDrillStore";
import {
  createTabResultData,
  deleteTabResultData,
  getTabResultRows,
} from "./tabResultDataStore";

interface StreamStats {
  rows: number;
  batches?: number;
  complete: boolean;
  /** Set once complete */
  durationMs?: number;
  affectedRows?: number[];
}

export class GroupedColumn {
  constructor(
    public id: string,
    public header: string,
  ) {}

  public toJson(): string {
    return JSON.stringify({
      id: this.id,
      header: this.header,
    });
  }

  static fromJson(json: string): GroupedColumn {
    const obj = JSON.parse(json);
    return new GroupedColumn(obj.id, obj.header);
  }
}

export interface TabData {
  id: string;
  title: string;
  query: string;
  queryId: string;
  schema: SchemaField[];
  error?: string;
  timestamp: number;
  streamStats?: StreamStats;
  isLoading: boolean;
  isCancelled: boolean;
  /** Grouped column names */
  groupedColumns: GroupedColumn[];
  /** Pinned column names */
  pinnedColumns: string[];
  /** Column order IDs */
  columnOrder: string[];
  /** Expanded state */
  expandedState: ExpandedState;
  sorting: SortingState;
  /** Only the columns that the user resized */
  columnSizing: ColumnSizingState;
  /** Set for a saved result until its rows are loaded, which happens when they are needed */
  savedRows?: "pending" | "loading";
  /** Set for a saved result, whose rows may not be loaded yet */
  rowCount?: number;
}

export interface Comparison {
  /** The older result */
  baseTabId: string;
  /** The newer result, whose tab shows the comparison */
  tabId: string;
  /** Empty until the user picks one, if none looks like a key */
  keyColumns: string[];
  view: "differences" | "all";
}

interface TabState {
  tabs: TabData[];
  activeTabId: string | null;
  comparison: Comparison | null;
  addTab: (query: string, queryId: string, tabId: string) => void;
  /** Brings back saved results, without their rows */
  restoreTabs: (savedTabs: SavedTab[]) => void;
  getTab: (id: string) => TabData | undefined;
  getTabsByQueryId: (queryId: string) => TabData[];
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;
  updateTab: (
    id: string,
    args: Omit<Partial<TabData>, "id" | "queryId">,
  ) => void;
  closeOtherTabs: (id: string) => void;
  closeTabsToRight: (id: string) => void;
  closeTabsToLeft: (id: string) => void;
  closeAllTabs: () => void;
  getActiveTab: () => TabData | null;
  startComparison: (
    baseTabId: string,
    tabId: string,
    keyColumns: string[],
  ) => void;
  updateComparison: (
    changes: Partial<Pick<Comparison, "keyColumns" | "view">>,
  ) => void;
  clearComparison: () => void;
}

/** A comparison ends when one of its tabs closes */
const keepComparison = (
  comparison: Comparison | null,
  tabs: TabData[],
): Comparison | null =>
  comparison &&
  [comparison.baseTabId, comparison.tabId].every((id) =>
    tabs.some((tab) => tab.id === id),
  )
    ? comparison
    : null;

export const useTabStore = create<TabState>((set, get) => ({
  tabs: [],
  activeTabId: null,
  comparison: null,

  addTab: (query: string, queryId: string, tabId: string): void => {
    if (get().tabs.find((tab) => tab.id === tabId)) {
      console.warn(`Tab with id ${tabId} already exists`);
      return;
    }

    // One query can return several results
    const resultNumber = get().getTabsByQueryId(queryId).length + 1;
    const newTab: TabData = {
      id: tabId,
      title: `${generateQueryTitle(query)}${resultNumber > 1 ? ` (${resultNumber})` : ""}`,
      query,
      queryId,
      schema: [],
      timestamp: Date.now(),
      isLoading: true,
      isCancelled: false,
      groupedColumns: [],
      pinnedColumns: [],
      columnOrder: [],
      expandedState: {},
      sorting: [],
      columnSizing: {},
    };

    createTabResultData(tabId);

    set((state) => ({
      tabs: [...state.tabs, newTab],
      activeTabId: newTab.id,
    }));

    // clear smart drill store
    useSmartDrillStore.getState().clearSelection();
  },

  restoreTabs: (savedTabs): void => {
    const restored = savedTabs
      .filter(({ id }) => !get().getTab(id))
      .map(
        (tab): TabData => ({
          ...tab,
          groupedColumns: tab.groupedColumns.map(
            ({ id, header }) => new GroupedColumn(id, header),
          ),
          isLoading: false,
          isCancelled: false,
          savedRows: "pending",
        }),
      );
    restored.forEach(({ id }) => createTabResultData(id));
    // A new query may have opened its tab already
    set(({ tabs, activeTabId }) => ({
      tabs: [...restored, ...tabs],
      activeTabId: activeTabId ?? restored.at(-1)?.id ?? null,
    }));
  },

  closeTab: (id: string): void => {
    if (!get().tabs.some((tab) => tab.id === id)) {
      return;
    }

    set((state) => {
      const tabIndex = state.tabs.findIndex((tab) => tab.id === id);
      if (tabIndex === -1) {
        return state;
      }

      const newTabs = [...state.tabs];
      newTabs.splice(tabIndex, 1);

      let newActiveTabId = state.activeTabId;
      if (id === state.activeTabId) {
        // If we're closing the active tab, activate the next tab or the previous one if there's no next
        if (newTabs.length > 0) {
          const newIndex = Math.min(tabIndex, newTabs.length - 1);
          newActiveTabId = newTabs[newIndex].id;
        } else {
          newActiveTabId = null;
        }
      }

      // clear smart drill store
      useSmartDrillStore.getState().clearSelection();
      // close context menu if open
      useGlobalContextMenuStore.getState().closeContextMenu();

      return {
        tabs: newTabs,
        activeTabId: newActiveTabId,
        comparison: keepComparison(state.comparison, newTabs),
      };
    });

    deleteTabResultData(id);
  },

  setActiveTab: (id: string): void => {
    // clear smart drill store
    useSmartDrillStore.getState().clearSelection();
    set({ activeTabId: id });
  },

  updateTab: (id, args): void => {
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.id === id ? { ...tab, ...args } : tab,
      ),
    }));
  },

  getTab: (id: string): TabData | undefined => {
    return get().tabs.find((tab) => tab.id === id);
  },

  getTabsByQueryId: (queryId: string): TabData[] => {
    return get().tabs.filter((tab) => tab.queryId === queryId);
  },

  closeOtherTabs: (id: string): void => {
    const currentTabs = get().tabs;
    const tabToKeep = currentTabs.find((tab) => tab.id === id);
    if (!tabToKeep) {
      return;
    }

    set((state) => {
      return {
        tabs: [tabToKeep],
        activeTabId: id,
        comparison: keepComparison(state.comparison, [tabToKeep]),
      };
    });
    currentTabs
      .filter((tab) => tab.id !== id)
      .forEach((tab) => deleteTabResultData(tab.id));
    // clear smart drill store
    useSmartDrillStore.getState().clearSelection();
    // close context menu if open
    useGlobalContextMenuStore.getState().closeContextMenu();
  },

  closeTabsToRight: (id: string): void => {
    const currentTabs = get().tabs;
    const tabIndex = currentTabs.findIndex((tab) => tab.id === id);
    if (tabIndex === -1) {
      return;
    }

    set((state) => {
      const newTabs = state.tabs.slice(0, tabIndex + 1);
      const newActiveTabId = newTabs.find((tab) => tab.id === state.activeTabId)
        ? state.activeTabId
        : id;

      return {
        tabs: newTabs,
        activeTabId: newActiveTabId,
        comparison: keepComparison(state.comparison, newTabs),
      };
    });
    currentTabs
      .slice(tabIndex + 1)
      .forEach((tab) => deleteTabResultData(tab.id));
    // clear smart drill store
    useSmartDrillStore.getState().clearSelection();
    // close context menu if open
    useGlobalContextMenuStore.getState().closeContextMenu();
  },

  closeTabsToLeft: (id: string): void => {
    const currentTabs = get().tabs;
    const tabIndex = currentTabs.findIndex((tab) => tab.id === id);
    if (tabIndex === -1) {
      return;
    }

    set((state) => {
      const newTabs = state.tabs.slice(tabIndex);
      const newActiveTabId = newTabs.find((tab) => tab.id === state.activeTabId)
        ? state.activeTabId
        : id;

      return {
        tabs: newTabs,
        activeTabId: newActiveTabId,
        comparison: keepComparison(state.comparison, newTabs),
      };
    });
    currentTabs
      .slice(0, tabIndex)
      .forEach((tab) => deleteTabResultData(tab.id));
    // clear smart drill store
    useSmartDrillStore.getState().clearSelection();
    // close context menu if open
    useGlobalContextMenuStore.getState().closeContextMenu();
  },

  closeAllTabs: (): void => {
    useGlobalContextMenuStore.getState().closeContextMenu();
    get().tabs.forEach((tab) => deleteTabResultData(tab.id));
    set({
      tabs: [],
      activeTabId: null,
      comparison: null,
    });
  },

  getActiveTab: (): TabData | null => {
    const { tabs, activeTabId } = get();
    return tabs.find((tab) => tab.id === activeTabId) ?? null;
  },

  startComparison: (baseTabId, tabId, keyColumns): void => {
    useSmartDrillStore.getState().clearSelection();
    set({ comparison: { baseTabId, tabId, keyColumns, view: "differences" } });
  },

  updateComparison: (changes): void => {
    // Other rows are displayed, so the selection would move to them
    useSmartDrillStore.getState().clearSelection();
    set(({ comparison }) => ({
      comparison: comparison && { ...comparison, ...changes },
    }));
  },

  clearComparison: (): void => {
    useSmartDrillStore.getState().clearSelection();
    set({ comparison: null });
  },
}));

export const getRowCount = (tab: TabData): number =>
  tab.rowCount ?? getTabResultRows(tab.id).length;
