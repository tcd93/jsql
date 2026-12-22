import { Table } from "@tanstack/react-table";
import { create } from "zustand";

interface CellContextMenu {
  type: "cell";
  x: number;
  y: number;
  cellId: string;
  /** Cells and columns have the same ids in tabs of similar queries */
  table: Table<unknown[]>;
}

interface TabContextMenu {
  type: "tab";
  x: number;
  y: number;
  tabId: string;
  tabIndex: number;
}

interface HeaderContextMenu {
  type: "header";
  x: number;
  y: number;
  columnId: string;
  table: Table<unknown[]>;
}

interface ExportDropdownMenu {
  type: "export";
  x: number;
  y: number;
  tabId: string;
}

interface PinDropdownMenu {
  type: "pin";
  x: number;
  y: number;
  tabId: string;
}

interface AggregationContextMenu {
  type: "aggregation";
  x: number;
  y: number;
  columnId: string;
  table: Table<unknown[]>;
}

type ContextMenu =
  | CellContextMenu
  | TabContextMenu
  | HeaderContextMenu
  | ExportDropdownMenu
  | PinDropdownMenu
  | AggregationContextMenu;

interface GlobalContextMenuState {
  contextMenu: ContextMenu | null;
  setContextMenu: (menu: ContextMenu | null) => void;
  closeContextMenu: () => void;
  isCellContextMenuOpen: (cellId: string, table: Table<unknown[]>) => boolean;
  isTabContextMenuOpen: () => boolean;
  isHeaderContextMenuOpen: (
    columnId: string,
    table: Table<unknown[]>,
  ) => boolean;
  isExportDropdownOpen: (tabId: string) => boolean;
  isPinDropdownOpen: (tabId: string) => boolean;
  isAggregationContextMenuOpen: (
    columnId: string,
    table: Table<unknown[]>,
  ) => boolean;
}

// Global click-outside handler setup
const handleClickOutside = (event: MouseEvent): void => {
  const target = event.target as Element;
  // Don't close if clicking inside the context menu
  if (target.closest('[role="menu"]')) {
    return;
  }
  // Don't close if clicking on export dropdown toggle
  if (target.closest('[data-export-dropdown-toggle="true"]')) {
    return;
  }
  // Don't close if clicking on pin dropdown toggle
  if (target.closest('[data-pin-dropdown-toggle="true"]')) {
    return;
  }
  // Close any open context menu
  useGlobalContextMenuStore.getState().closeContextMenu();
};

// Set up the global click handler once
document.addEventListener("click", handleClickOutside, true);

export const useGlobalContextMenuStore = create<GlobalContextMenuState>(
  (set, get) => ({
    contextMenu: null,
    setContextMenu: (menu): void => set({ contextMenu: menu }),
    closeContextMenu: (): void => {
      const { contextMenu } = get();
      if (contextMenu !== null) {
        set({ contextMenu: null });
      }
    },
    isCellContextMenuOpen: (cellId, table): boolean => {
      const { contextMenu } = get();
      return (
        contextMenu?.type === "cell" &&
        contextMenu.cellId === cellId &&
        contextMenu.table === table
      );
    },
    isTabContextMenuOpen: (): boolean => {
      const { contextMenu } = get();
      return contextMenu?.type === "tab";
    },
    isHeaderContextMenuOpen: (columnId, table): boolean => {
      const { contextMenu } = get();
      return (
        contextMenu?.type === "header" &&
        contextMenu.columnId === columnId &&
        contextMenu.table === table
      );
    },
    isExportDropdownOpen: (tabId: string): boolean => {
      const { contextMenu } = get();
      return contextMenu?.type === "export" && contextMenu.tabId === tabId;
    },
    isPinDropdownOpen: (tabId: string): boolean => {
      const { contextMenu } = get();
      return contextMenu?.type === "pin" && contextMenu.tabId === tabId;
    },
    isAggregationContextMenuOpen: (columnId, table): boolean => {
      const { contextMenu } = get();
      return (
        contextMenu?.type === "aggregation" &&
        contextMenu.columnId === columnId &&
        contextMenu.table === table
      );
    },
  })
);
