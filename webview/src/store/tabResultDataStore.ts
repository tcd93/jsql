import { Observable, Subject } from "rxjs";

const MIN_UPDATE_DELAY_MS = 50;
const MAX_UPDATE_DELAY_MS = 2000;
/** The grid processes all its rows again at each update, so the more it has, the less often */
const ROWS_PER_DELAY_MS = 50;

export interface TabResultDataSource {
  /** Emits after rows were added, but not for every batch */
  readonly rowsChanged: Observable<void>;
  getRows(): unknown[][];
}

class TabResultData implements TabResultDataSource {
  private rows: unknown[][] = [];
  getDisplayedRows = (): unknown[][] => this.rows;
  private readonly subject = new Subject<void>();
  readonly rowsChanged = this.subject.asObservable();
  private timer: ReturnType<typeof setTimeout> | undefined;

  append(rows: unknown[][]): void {
    for (const row of rows) {
      this.rows.push(row);
    }
    this.timer ??= setTimeout(
      () => this.flush(),
      Math.min(
        MAX_UPDATE_DELAY_MS,
        Math.max(MIN_UPDATE_DELAY_MS, this.rows.length / ROWS_PER_DELAY_MS),
      ),
    );
  }

  /** Shows the rows that are still waiting for the next update */
  flush(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
      this.subject.next();
    }
  }

  getRows(): unknown[][] {
    return this.rows;
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.subject.complete();
    this.rows = [];
  }
}

const tabResultData = new Map<string, TabResultData>();

export const createTabResultData = (tabId: string): void => {
  tabResultData.set(tabId, new TabResultData());
};

export const appendTabResultData = (tabId: string, rows: unknown[][]): void => {
  const resultData = tabResultData.get(tabId);
  if (!resultData) {
    console.error(`No result data store found for tab ${tabId}`);
    return;
  }

  resultData.append(rows);
};

export const flushTabResultData = (tabId: string): void =>
  tabResultData.get(tabId)?.flush();

export const getTabResultData = (tabId: string): TabResultData | undefined =>
  tabResultData.get(tabId);

export const getTabResultRows = (tabId: string): unknown[][] =>
  tabResultData.get(tabId)?.getRows() ?? [];

export const setDisplayedRowsSource = (
  tabId: string,
  getDisplayedRows: () => unknown[][],
): void => {
  const resultData = tabResultData.get(tabId);
  if (resultData) {
    resultData.getDisplayedRows = getDisplayedRows;
  }
};

/** Rows that match the search, in the order they are sorted and grouped in */
export const getDisplayedRows = (tabId: string): unknown[][] =>
  tabResultData.get(tabId)?.getDisplayedRows() ?? [];

export const deleteTabResultData = (tabId: string): void => {
  const resultData = tabResultData.get(tabId);
  if (resultData) {
    resultData.dispose();
    tabResultData.delete(tabId);
  }
};
