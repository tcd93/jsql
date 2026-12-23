import { useState, useEffect } from "react";
import { startWith } from "rxjs";
import { getTabResultData, getTabResultRows } from "../store/tabResultDataStore";

/** The rows of a tab, updated while they stream in, but not for every batch. */
export const useTabRows = (tabId: string): unknown[][] => {
  // A copy, because the store adds to the same array
  const [rows, setRows] = useState(() => [...getTabResultRows(tabId)]);
  const resultData = getTabResultData(tabId);

  useEffect(() => {
    const subscription = resultData?.rowsChanged
      .pipe(startWith(undefined))
      .subscribe(() => setRows([...resultData.getRows()]));

    return (): void => {
      subscription?.unsubscribe();
    };
  }, [resultData]);

  useEffect(() => {
    resultData?.updateShown();
  }, [resultData, rows]);

  return rows;
};
