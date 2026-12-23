import { useEffect } from "react";
import { Subscription, auditTime, merge } from "rxjs";
import { useComparisonResultStore } from "../store/comparisonResultStore";
import { getTabResultData, getTabResultRows } from "../store/tabResultDataStore";
import { TabData, useTabStore } from "../store/tabStore";
import { mapColumns, RowComparison } from "../utils/comparisonUtils";

interface ComparisonConfiguration {
  baseTab: TabData;
  comparisonTab: TabData;
  keyColumnNames: string[];
}

const sameConfiguration = (
  left: ComparisonConfiguration | null,
  right: ComparisonConfiguration | null,
): boolean => {
  if (!left || !right) {
    return left === right;
  }

  return (
    left.baseTab.id === right.baseTab.id &&
    left.comparisonTab.id === right.comparisonTab.id &&
    left.baseTab.schema === right.baseTab.schema &&
    left.comparisonTab.schema === right.comparisonTab.schema &&
    left.keyColumnNames.length === right.keyColumnNames.length &&
    left.keyColumnNames.every(
      (key, index) =>
        key.toLowerCase() === right.keyColumnNames[index].toLowerCase(),
    )
  );
};

export const useComparisonSync = (): void => {
  useEffect(() => {
    let configuration: ComparisonConfiguration | null = null;
    let dataSubscription: Subscription | undefined;

    const syncConfiguration = (): void => {
      const state = useTabStore.getState();
      const baseTab = state.tabs.find(
        (tab) => tab.id === state.comparison?.baseTabId,
      );
      const comparisonTab = state.tabs.find(
        (tab) => tab.id === state.comparison?.tabId,
      );
      const nextConfiguration =
        state.comparison && baseTab && comparisonTab
          ? {
              baseTab,
              comparisonTab,
              keyColumnNames: state.comparison.keyColumns,
            }
          : null;

      if (sameConfiguration(configuration, nextConfiguration)) {
        return;
      }

      dataSubscription?.unsubscribe();
      dataSubscription = undefined;
      configuration = nextConfiguration;

      useComparisonResultStore.setState({ tabId: null, result: null });
      if (!nextConfiguration) {
        return;
      }

      const { baseTab: base, comparisonTab: comparison, keyColumnNames } =
        nextConfiguration;
      const columnMappings = mapColumns(base.schema, comparison.schema);
      const sharedColumns = new Set(
        columnMappings.map((mapping) => mapping.columnName.toLowerCase()),
      );
      const baseData = getTabResultData(base.id);
      const comparisonData = getTabResultData(comparison.id);
      if (
        keyColumnNames.length === 0 ||
        keyColumnNames.some((key) => !sharedColumns.has(key.toLowerCase())) ||
        !baseData ||
        !comparisonData
      ) {
        return;
      }

      const rowComparison = new RowComparison(
        getTabResultRows(base.id),
        getTabResultRows(comparison.id),
        columnMappings,
        keyColumnNames,
      );
      const publishResult = (): void => {
        useComparisonResultStore.setState({
          tabId: comparison.id,
          result: rowComparison.getResult(),
        });
      };
      const updateResult = (): void => {
        if (rowComparison.update()) {
          publishResult();
        }
      };

      dataSubscription = merge(
        baseData.batchedDataStream,
        comparisonData.batchedDataStream,
      )
        .pipe(auditTime(0))
        .subscribe(updateResult);

      publishResult();
    };

    const unsubscribe = useTabStore.subscribe(syncConfiguration);
    syncConfiguration();

    return (): void => {
      unsubscribe();
      dataSubscription?.unsubscribe();
      useComparisonResultStore.setState({ tabId: null, result: null });
    };
  }, []);
};
