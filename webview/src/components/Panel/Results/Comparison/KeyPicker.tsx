import React, { useCallback, useRef, useState } from "react";
import { FaChevronDown } from "react-icons/fa";
import { useTabStore } from "../../../../store/tabStore";
import styles from "./Comparison.module.css";
import { useDismiss } from "./useDismiss";

/** Chooses the columns that match the rows of both results */
export const KeyPicker: React.FC<{
  keyColumns: string[];
  /** Columns that both results have */
  columns: string[];
}> = ({ keyColumns, columns }) => {
  // Without a key there is nothing to show yet, so ask for it
  const [isOpen, setIsOpen] = useState(keyColumns.length === 0);
  const containerRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setIsOpen(false), []);
  useDismiss(containerRef, isOpen, close);
  const updateComparison = useTabStore((state) => state.updateComparison);

  return (
    <div ref={containerRef} className={styles.menuContainer}>
      <button
        type="button"
        className={styles.keyButton}
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        title="Change the columns that match the rows"
      >
        <span className={styles.keyNames}>
          {keyColumns.length > 0
            ? `matched by ${keyColumns.join(", ")}`
            : "choose a key"}
        </span>
        <FaChevronDown size={9} />
      </button>
      {isOpen && (
        <div className={`${styles.popup} ${styles.keyPicker}`}>
          <div className={styles.popupTitle}>Match rows by</div>
          {columns.map((name) => (
            <label key={name} className={styles.keyOption}>
              <input
                type="checkbox"
                checked={keyColumns.includes(name)}
                onChange={(event) =>
                  updateComparison({
                    keyColumns: event.target.checked
                      ? [...keyColumns, name]
                      : keyColumns.filter((key) => key !== name),
                  })
                }
              />
              {name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
};
