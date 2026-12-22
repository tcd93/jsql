import React from "react";
import { useTabStore } from "../../../store/tabStore";
import { getVSCodeAPI } from "../../../utils/vscode";
import styles from "./EmptyResults.module.css";

// Bar widths per column, so the placeholder reads as id, name, amount and date
const GHOST_ROWS = [
  [10, 44, 22, 34],
  [10, 30, 30, 34],
  [10, 52, 16, 34],
  [10, 38, 26, 34],
];
const COLUMN_X = [12, 36, 104, 150];

const EmptyResults: React.FC = () => {
  const isRunning = useTabStore((state) => state.runningQueryIds.length > 0);

  const runCommand = (
    type: "jSql.openEditor" | "jSql.chooseConnection"
  ): void => {
    getVSCodeAPI().postMessage({ type });
  };

  return (
    <div className={styles.emptyResults}>
      <div className={styles.content}>
        <svg
          className={`${styles.ghost} ${isRunning ? styles.running : ""}`}
          viewBox="0 0 200 116"
          aria-hidden="true"
        >
          <path className={styles.line} d="M.5 20.5h199M54.5.5v20M108.5.5v20" />
          <path className={styles.activeTab} d="M1 20h53" />
          <path className={styles.line} d="M28.5 20v96M96.5 20v96M142.5 20v96" />
          <path className={styles.header} d="M36 31h28M104 31h20M150 31h24" />
          <path className={styles.header} d="M10 10h32M64 10h30" />
          <rect className={styles.line} x=".5" y=".5" width="199" height="115" rx="4" />
          {GHOST_ROWS.map((widths, row) => (
            <path
              key={widths.join()}
              className={styles.row}
              style={{ animationDelay: `${row * 0.15}s` }}
              d={widths
                .map((width, col) => `M${COLUMN_X[col]} ${49 + row * 18}h${width}`)
                .join("")}
            />
          ))}
        </svg>

        <div className={styles.text}>
          <div role="status">
            <h2>{isRunning ? "Running query\u2026" : "No open results"}</h2>
            <p>
              {isRunning ? (
                "The first result set opens here when it's ready."
              ) : (
                <>
                  Press <kbd>Shift</kbd> + <kbd>Enter</kbd> in a SQL editor to
                  run the query at your cursor. Each result set opens in its own
                  tab.
                </>
              )}
            </p>
          </div>
          {!isRunning && (
            <div className={styles.actions}>
              <button type="button" onClick={() => runCommand("jSql.openEditor")}>
                New query
              </button>
              <button
                type="button"
                className={styles.secondary}
                onClick={() => runCommand("jSql.chooseConnection")}
              >
                Choose connection
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default EmptyResults;
