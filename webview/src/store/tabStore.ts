import { SchemaField } from "@src/types";
import { generateQueryTitle } from "@src/utils";
import { ExpandedState } from "@tanstack/react-table";
import { create } from "zustand";
import { useGlobalContextMenuStore } from "./globalContextMenuStore";
import { useSmartDrillStore } from "./smartDrillStore";
import {
  createTabResultData,
  deleteTabResultData,
} from "./tabResultDataStore";

interface StreamStats {
  rows: number;
  batches?: number;
  complete: boolean;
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
}

interface TabState {
  tabs: TabData[];
  runningQueryIds: string[];
  setQueryRunning: (queryId: string, running: boolean) => void;
  activeTabId: string | null;
  selectedBaseTabId: string | null;
  selectedComparisonTabId: string | null;
  selectedComparisonKeyColumns: string[];
  addTab: (query: string, queryId: string, tabId: string) => void;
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
  setBaseTab: (id: string) => void;
  clearComparison: () => void;
  compareWithSelectedTab: (id: string, keyColumnNames: string[]) => void;
}

const comparisonStateAfterTabChanges = (
  state: Pick<
    TabState,
    | "selectedBaseTabId"
    | "selectedComparisonTabId"
    | "selectedComparisonKeyColumns"
  >,
  tabs: TabData[],
): Partial<
  Pick<
    TabState,
    | "selectedBaseTabId"
    | "selectedComparisonTabId"
    | "selectedComparisonKeyColumns"
  >
> => {
  if (
    state.selectedBaseTabId &&
    !tabs.some((tab) => tab.id === state.selectedBaseTabId)
  ) {
    return {
      selectedBaseTabId: null,
      selectedComparisonTabId: null,
      selectedComparisonKeyColumns: [],
    };
  }

  if (
    state.selectedComparisonTabId &&
    !tabs.some((tab) => tab.id === state.selectedComparisonTabId)
  ) {
    return {
      selectedComparisonTabId: null,
      selectedComparisonKeyColumns: [],
    };
  }

  return {};
};

export const useTabStore = create<TabState>((set, get) => ({
  tabs: [],
  runningQueryIds: [],
  activeTabId: null,
  selectedBaseTabId: null,
  selectedComparisonTabId: null,
  selectedComparisonKeyColumns: [],
  comparisonMode: false,

  setQueryRunning: (queryId: string, running: boolean): void => {
    set((state) => {
      const others = state.runningQueryIds.filter((id) => id !== queryId);
      return { runningQueryIds: running ? [...others, queryId] : others };
    });
  },

  addTab: (query: string, queryId: string, tabId: string): void => {
    if (get().tabs.find((tab) => tab.id === tabId)) {
      console.warn(`Tab with id ${tabId} already exists`);
      return;
    }

    const newTab: TabData = {
      id: tabId,
      title: generateQueryTitle(query),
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
    };

    createTabResultData(tabId);

    set((state) => ({
      tabs: [...state.tabs, newTab],
      activeTabId: newTab.id,
    }));

    // clear smart drill store
    useSmartDrillStore.getState().clearSelection();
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

      let newActiveTabId;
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
        ...comparisonStateAfterTabChanges(state, newTabs),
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
        ...comparisonStateAfterTabChanges(state, [tabToKeep]),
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
        ...comparisonStateAfterTabChanges(state, newTabs),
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
        ...comparisonStateAfterTabChanges(state, newTabs),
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
      selectedBaseTabId: null,
      selectedComparisonTabId: null,
      selectedComparisonKeyColumns: [],
    });
  },

  getActiveTab: (): TabData | null => {
    const { tabs, activeTabId } = get();
    return tabs.find((tab) => tab.id === activeTabId) ?? null;
  },

  setBaseTab: (id: string): void => {
    set({
      selectedBaseTabId: id,
      selectedComparisonTabId: null,
      selectedComparisonKeyColumns: [],
    });
  },

  clearComparison: (): void => {
    set({
      selectedBaseTabId: null,
      selectedComparisonTabId: null,
      selectedComparisonKeyColumns: [],
    });
  },

  compareWithSelectedTab: (id: string, keyColumnNames: string[]): void => {
    const { selectedBaseTabId } = get();
    if (selectedBaseTabId && selectedBaseTabId !== id) {
      set({
        selectedComparisonTabId: id,
        selectedComparisonKeyColumns: keyColumnNames,
        activeTabId: id,
      });
    }
  },
}));
