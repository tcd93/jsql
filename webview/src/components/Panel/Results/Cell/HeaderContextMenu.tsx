import { Header } from "@tanstack/react-table";
import React from "react";
import { createPortal } from "react-dom";
import { useMenuContext } from "../../../../hooks/useMenuContext";
import { copySelectedCells } from "../../../../services/ClipboardService";
import { useGlobalContextMenuStore } from "../../../../store/globalContextMenuStore";
import { useSmartDrillStore } from "../../../../store/smartDrillStore";
import { useTabStore } from "../../../../store/tabStore";
import styles from "./CellContextMenu.module.css";

interface CellContextMenuProps {
  x: number;
  y: number;
  header: Header<unknown[], unknown>;
}

export const HeaderContextMenu: React.FC<CellContextMenuProps> = ({
  x,
  y,
  header,
}) => {
  // Adjust position to keep menu within viewport
  const adjustedX = Math.min(x, window.innerWidth - 160); // 160px is menu width
  const adjustedY = Math.min(y, window.innerHeight - 130); // 130px is approximate menu height

  const { menuRef } = useMenuContext();
  const { selectColumn } = useSmartDrillStore();
  const closeContextMenu = useGlobalContextMenuStore(
    (state) => state.closeContextMenu
  );
  const activeTab = useTabStore((state) => state.getActiveTab());
  const pinnedColumns = activeTab?.pinnedColumns ?? [];
  const updateTab = useTabStore((state) => state.updateTab);
  const columnName =
    header.column.columnDef.header?.toString() ?? header.column.id;
  const isPinned = pinnedColumns.includes(columnName);

  const handleCopyColumn = async (
    format?: "grid" | "in-list"
  ): Promise<void> => {
    selectColumn(header);
    await copySelectedCells(format);
    closeContextMenu();
  };

  const handleCopyColumnName = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(columnName);
    } catch (error) {
      console.error("Failed to copy column name:", error);
    } finally {
      closeContextMenu();
    }
  };

  const handleTogglePin = (): void => {
    if (!activeTab) {
      closeContextMenu();
      return;
    }

    updateTab(activeTab.id, {
      pinnedColumns: isPinned
        ? pinnedColumns.filter((name) => name !== columnName)
        : [...pinnedColumns, columnName],
    });
    closeContextMenu();
  };

  const menu = (
    <>
      <div
        ref={menuRef}
        className={styles.contextMenu}
        style={{
          left: adjustedX,
          top: adjustedY,
        }}
        role="menu"
        tabIndex={0}
      >
        <button
          className={styles.menuItem}
          role="menuitem"
          onClick={handleCopyColumnName}
        >
          Copy column name
        </button>
        <button
          className={styles.menuItem}
          role="menuitem"
          onClick={() => handleCopyColumn()}
        >
          Copy Column
        </button>
        <button
          className={styles.menuItem}
          role="menuitem"
          onClick={() => handleCopyColumn("in-list")}
        >
          Copy Column as IN (…)
        </button>
        <button
          className={styles.menuItem}
          role="menuitemcheckbox"
          aria-checked={isPinned}
          onClick={handleTogglePin}
        >
          {isPinned ? "Unpin Column" : "Pin Column"}
        </button>
      </div>
    </>
  );

  return createPortal(menu, document.body);
};
