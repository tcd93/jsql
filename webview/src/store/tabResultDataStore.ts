import { Observable, Subject, bufferTime, filter, map, share } from "rxjs";

const RESULT_BATCH_INTERVAL = 50;
const RESULT_BATCH_SIZE = 50;

export interface TabResultDataSource {
  readonly batchedDataStream: Observable<unknown[][]>;
  getRows(): unknown[][];
}

class TabResultData implements TabResultDataSource {
  private rows: unknown[][] = [];
  getDisplayedRows = (): unknown[][] => this.rows;
  private readonly subject = new Subject<unknown[][]>();
  readonly batchedDataStream = this.subject.pipe(
    bufferTime(RESULT_BATCH_INTERVAL, undefined, RESULT_BATCH_SIZE),
    filter((batch) => batch.length > 0),
    map((batch) => batch.flat()),
    share(),
  );

  append(rows: unknown[][]): void {
    for (const row of rows) {
      this.rows.push(row);
    }
    this.subject.next(rows);
  }

  getRows(): unknown[][] {
    return this.rows;
  }

  dispose(): void {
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
