import React from "react";
import { useTabStore } from "../../../../store/tabStore";
import { ComparisonResult } from "../../../../utils/comparisonUtils";
import styles from "./ResultsTable.module.css";

interface EmptyStateProps {
  tabId: string;
  searchText: string;
  /** Rows shown in the grid */
  rowCount: number;
  /** Set while only the differences are shown */
  comparisonResult: ComparisonResult | null;
}

/** Tells why the grid has no rows */
export const EmptyState: React.FC<EmptyStateProps> = ({
  tabId,
  searchText,
  rowCount,
  comparisonResult,
}) => {
  const hasColumns = useTabStore(
    (state) => (state.getTab(tabId)?.schema.length ?? 0) > 0,
  );
  const stats = useTabStore((state) => state.getTab(tabId)?.streamStats);

  if (!hasColumns) {
    if (!stats?.complete) {
      return <div className={styles.emptyState}>No data to display</div>;
    }
    const affectedRows = stats.affectedRows?.filter((row) => row > 0) ?? [];
    return (
      <div className={styles.emptyState}>
        <p>
          Query completed with {stats.rows} rows ({stats.batches} batch
          {stats.batches !== 1 ? "es" : ""})
        </p>
        {affectedRows.length > 0 && (
          <p>Affected {affectedRows.join(", ")} rows</p>
        )}
      </div>
    );
  }
  if (searchText.trim() && rowCount === 0 && stats?.complete) {
    return <div className={styles.emptyState}>No rows match your search.</div>;
  }
  if (searchText === "" && comparisonResult?.differences.length === 0) {
    return (
      <div className={styles.emptyState}>
        {comparisonResult.counts.skipped
          ? "No differences in the rows that could be matched."
          : "Both results are the same."}
      </div>
    );
  }
  return null;
};
