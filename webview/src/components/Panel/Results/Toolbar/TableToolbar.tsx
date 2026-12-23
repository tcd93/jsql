import { SchemaField } from "@src/types";
import React, { useMemo } from "react";
import { FaSearchPlus } from "react-icons/fa";
import { startSmartDrill } from "../../../../services/SmartDrillService";
import { useFooterStore } from "../../../../store/footerStore";
import { useSchemaStore } from "../../../../store/schemaStore";
import { useSmartDrillStore } from "../../../../store/smartDrillStore";
import { CompareMenu } from "../Comparison/CompareMenu";
import { GroupDropZone } from "../Table/GroupDropZone";
import ExportButton from "./ExportButton";
import PinButton from "./PinButton";
import { ResultStats } from "./ResultStats";
import styles from "./TableToolbar.module.css";
import buttonStyles from "./ToolbarButton.module.css";

interface TableToolbarProps {
  searchText: string;
  setSearchText: (filter: string) => void;
  matches: { shown: number; total: number } | null;
  className?: string;
  tabId: string;
  schema: SchemaField[];
}

const TableToolbar: React.FC<TableToolbarProps> = ({
  searchText,
  setSearchText,
  matches,
  tabId,
}) => {
  // Smart Drill state
  // Only subscribe to the length and loading state, not the entire array
  const selectedCellsCount = useSmartDrillStore(
    (state) => state.selectedCells.size
  );
  const isSchemaLoading = useSchemaStore((state) => state.isLoading);
  const isSmartDrillLoading = useSmartDrillStore((state) => state.isLoading);

  const hasSelectedCells = selectedCellsCount > 0;
  const showFooter = useFooterStore((state) => state.showFooter);
  const toggleFooter = useFooterStore((state) => state.toggleFooter);

  // Calculate unique columns only when we have selections - get fresh data when needed
  const uniqueColumns = useMemo(() => {
    if (selectedCellsCount === 0) {
      return 0;
    }
    const selectedCells = useSmartDrillStore.getState().selectedCells;
    return new Set(
      Array.from(selectedCells.values()).map((cell) => cell.column.id)
    ).size;
  }, [selectedCellsCount]);

  return (
    <>
      <div className={styles.tableToolbar}>
        <ResultStats tabId={tabId} matches={matches} />

        {/* Smart Drill Section */}
        {hasSelectedCells && (
          <div className={styles.leftSection}>
            <button
              className={buttonStyles.button}
              onClick={startSmartDrill}
              disabled={isSmartDrillLoading || isSchemaLoading}
              title={
                isSchemaLoading
                  ? "Loading schema data..."
                  : isSmartDrillLoading
                  ? "Performing smart drill analysis..."
                  : "Perform smart drill analysis on selected cells"
              }
            >
              {isSmartDrillLoading || isSchemaLoading ? (
                <span className={styles.spinner} />
              ) : (
                <FaSearchPlus />
              )}
            </button>

            <span>
              {selectedCellsCount} cell{selectedCellsCount !== 1 ? "s" : ""}{" "}
              selected in {uniqueColumns} column{uniqueColumns !== 1 ? "s" : ""}
            </span>
          </div>
        )}

        <div className={styles.centerSection}>
          <GroupDropZone tabId={tabId} />
        </div>

        {/* Right Section */}
        <div className={styles.rightSection}>
          <ExportButton currentTabId={tabId} />
          <PinButton currentTabId={tabId} />
          <button
            className={`${buttonStyles.button} ${
              showFooter ? buttonStyles.active : ""
            }`}
            onClick={toggleFooter}
            title={showFooter ? "Hide totals row" : "Show totals row"}
            aria-label="Totals row"
            aria-pressed={showFooter}
          >
            ∑
          </button>
          <CompareMenu tabId={tabId} />
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Search rows..."
            aria-label="Search rows"
            onChange={(e) => {
              setSearchText(e.target.value);
            }}
            value={searchText}
          />
        </div>
      </div>
    </>
  );
};

export default TableToolbar;
