import { create } from "zustand";
import { ComparisonResult } from "../utils/comparisonUtils";

interface ComparisonResultState {
  /** The tab that shows the comparison */
  tabId: string | null;
  result: ComparisonResult | null;
}

export const useComparisonResultStore = create<ComparisonResultState>(() => ({
  tabId: null,
  result: null,
}));
