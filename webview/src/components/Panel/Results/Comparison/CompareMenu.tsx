import React, { useCallback, useRef, useState } from "react";
import { VscDiff } from "react-icons/vsc";
import { useShallow } from "zustand/react/shallow";
import { getTabResultRows } from "../../../../store/tabResultDataStore";
import { TabData, useTabStore } from "../../../../store/tabStore";
import { getKeyCandidates } from "../../../../utils/comparisonUtils";
import { formatTime } from "../../../../utils/formatUtils";
import buttonStyles from "../Toolbar/ToolbarButton.module.css";
import styles from "./Comparison.module.css";
import { useDismiss } from "./useDismiss";

/** Picks the older result to compare this one with */
export const CompareMenu: React.FC<{ tabId: string }> = ({ tabId }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setIsOpen(false), []);
  useDismiss(containerRef, isOpen, close);

  const tab = useTabStore((state) => state.getTab(tabId));
  const otherTabs = useTabStore(
    useShallow((state) =>
      state.tabs.filter((other) => other.id !== tabId && other.schema.length),
    ),
  );
  const isComparing = useTabStore((state) => state.comparison?.tabId === tabId);
  const startComparison = useTabStore((state) => state.startComparison);

  const compareWith = (base: TabData, keys: string[]): void => {
    startComparison(base.id, tabId, keys);
    close();
  };

  const hasOtherTabs = otherTabs.length > 0;
  return (
    <div ref={containerRef} className={styles.menuContainer}>
      <button
        type="button"
        className={`${buttonStyles.button} ${isComparing ? buttonStyles.active : ""}`}
        onClick={() => setIsOpen(!isOpen)}
        disabled={!hasOtherTabs}
        aria-expanded={isOpen}
        title={
          hasOtherTabs
            ? "Compare with another result"
            : "Compare with another result (needs at least 2 results)"
        }
      >
        <VscDiff />
        Compare
      </button>
      {isOpen && (
        <div className={`${styles.popup} ${styles.menu}`}>
          <div className={styles.popupTitle}>Compare {tab?.title} with</div>
          {otherTabs.toReversed().map((other) => {
            const candidates = getKeyCandidates(
              other.schema,
              tab?.schema ?? [],
            );
            const key = candidates.find(({ isLikelyKey }) => isLikelyKey);
            const rowCount = getTabResultRows(other.id).length;
            return (
              <button
                key={other.id}
                type="button"
                className={styles.menuItem}
                disabled={candidates.length === 0}
                title={other.query}
                onClick={() => compareWith(other, key ? [key.name] : [])}
              >
                <span className={styles.menuItemTitle}>{other.title}</span>
                <span>{formatTime(other.timestamp)}</span>
                <span className={styles.menuItemInfo}>
                  {candidates.length === 0
                    ? "No shared columns"
                    : `${rowCount.toLocaleString("en-US")} row${rowCount !== 1 ? "s" : ""}`}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
