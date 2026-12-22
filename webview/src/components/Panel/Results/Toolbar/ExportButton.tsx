import React, { useEffect, useCallback, useMemo } from "react";
import { FaDownload, FaChevronDown } from "react-icons/fa";
import { useExportStore } from "../../../../store/exportStore";
import { useGlobalContextMenuStore } from "../../../../store/globalContextMenuStore";
import { getDisplayedRows } from "../../../../store/tabResultDataStore";
import { useTabStore } from "../../../../store/tabStore";
import { exportTableData } from "../../../../utils/exportUtils";
import styles from "./ExportButton.module.css";
import { ExportDropdownMenu } from "./ExportDropdownMenu";
import buttonStyles from "./ToolbarButton.module.css";

interface ExportButtonProps {
  currentTabId: string;
}

const ExportButton: React.FC<ExportButtonProps> = ({ currentTabId }) => {
  const isExporting = useExportStore((state) => state.isExporting);

  const tabSchema = useTabStore((state) => state.getTab(currentTabId)?.schema);
  const isLoading = useTabStore(
    (state) => state.getTab(currentTabId)?.isLoading ?? false
  );
  const setContextMenu = useGlobalContextMenuStore(
    (state) => state.setContextMenu
  );
  const closeContextMenu = useGlobalContextMenuStore(
    (state) => state.closeContextMenu
  );
  const isExportDropdownOpen = useGlobalContextMenuStore((state) =>
    state.isExportDropdownOpen(currentTabId)
  );

  // Handle markdown copy success
  const handleMarkdownCopySuccess = useCallback(
    (event: CustomEvent<{ tabId: string }>): void => {
      // Only close if it's for the current tab
      if (event.detail.tabId === currentTabId) {
        closeContextMenu();
      }
    },
    [closeContextMenu, currentTabId]
  );

  // Register custom event listener for markdown copy success
  useEffect(() => {
    window.addEventListener(
      "markdownCopySuccess",
      handleMarkdownCopySuccess as EventListener
    );
    return (): void => {
      window.removeEventListener(
        "markdownCopySuccess",
        handleMarkdownCopySuccess as EventListener
      );
    };
  }, [handleMarkdownCopySuccess]);

  const handleQuickCSVExport = async (): Promise<void> => {
    if (!tabSchema || isExporting) {
      return;
    }
    const tabData = getDisplayedRows(currentTabId);
    if (tabData.length === 0) {
      return;
    }

    try {
      await exportTableData(tabData, tabSchema, {
        format: "csv",
        includeHeaders: true,
      });
    } catch (error) {
      console.error("Export failed:", error);
    }
  };

  const toggleDropdown = (event: React.MouseEvent): void => {
    if (!isLoading && !isExporting) {
      event.preventDefault();
      event.stopPropagation();

      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      const x = rect.left;
      const y = rect.bottom + 4; // Add small gap below button

      if (isExportDropdownOpen) {
        closeContextMenu();
      } else {
        setContextMenu({
          type: "export",
          x,
          y,
          tabId: currentTabId,
        });
      }
    }
  };

  const isButtonDisabled = useMemo(
    () => isLoading || isExporting,
    [isLoading, isExporting]
  );
  const buttonTitle = useMemo(
    () =>
      isButtonDisabled
        ? isLoading
          ? "Loading data..."
          : "Exporting..."
        : "Export the shown rows as CSV",
    [isButtonDisabled, isLoading]
  );

  const exportDropdownMenu = useGlobalContextMenuStore((state) =>
    state.contextMenu?.type === "export" ? state.contextMenu : null
  );

  return (
    <>
      <div className={styles.exportButton}>
        {/* Main Export Button (Quick CSV Export) */}
        <button
          className={buttonStyles.button}
          onClick={handleQuickCSVExport}
          disabled={isButtonDisabled}
          title={buttonTitle}
        >
          {isExporting ? (
            <span className={styles.spinner} />
          ) : (
            <FaDownload />
          )}
        </button>

        {/* Dropdown Toggle Button */}
        <button
          className={`${buttonStyles.button} ${styles.toggle} ${
            isExportDropdownOpen ? buttonStyles.active : ""
          }`}
          onClick={toggleDropdown}
          disabled={isButtonDisabled}
          title="More export options"
          data-export-dropdown-toggle="true"
        >
          <FaChevronDown className={styles.chevronIcon} />
        </button>
      </div>
      {exportDropdownMenu && (
        <ExportDropdownMenu
          x={exportDropdownMenu.x}
          y={exportDropdownMenu.y}
          tabId={exportDropdownMenu.tabId}
        />
      )}
    </>
  );
};

export default ExportButton;
