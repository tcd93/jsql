import { create } from "zustand";

/** Shared by all tabs, as the extension's replies don't tell which tab exported */
export const useExportStore = create<{ isExporting: boolean }>(() => ({
  isExporting: false,
}));
