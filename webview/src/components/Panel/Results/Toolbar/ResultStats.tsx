import React from "react";
import { getTabResultRows } from "../../../../store/tabResultDataStore";
import { useTabStore } from "../../../../store/tabStore";
import { formatDuration } from "../../../../utils/formatUtils";
import styles from "./TableToolbar.module.css";

/** Row count of this result set, and how long its query took. */
export const ResultStats: React.FC<{ tabId: string }> = ({ tabId }) => {
  const stats = useTabStore((state) => state.getTab(tabId)?.streamStats);
  const isLoading = useTabStore((state) => state.getTab(tabId)?.isLoading);
  // `stats.rows` counts the rows of all result sets of the query
  const rowCount = getTabResultRows(tabId).length;

  const status = isLoading
    ? "running\u2026"
    : !stats?.complete
      ? "cancelled"
      : stats.durationMs !== undefined && formatDuration(stats.durationMs);

  return (
    <span className={styles.stats}>
      {rowCount.toLocaleString("en-US")} row{rowCount !== 1 ? "s" : ""}
      {status && ` \u00b7 ${status}`}
    </span>
  );
};
