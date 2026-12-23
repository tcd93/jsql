import { afterEach, describe, expect, it, vi } from "vitest";
import {
  appendTabResultData,
  createTabResultData,
  deleteTabResultData,
  flushTabResultData,
  getTabResultData,
} from "./tabResultDataStore";

const tabId = "result-data-store-test";

afterEach(() => {
  deleteTabResultData(tabId);
  vi.useRealTimers();
});

describe("tabResultDataStore", () => {
  it("appends rows without replacing the stored row array", () => {
    createTabResultData(tabId);
    const resultData = getTabResultData(tabId);
    const rows = resultData?.getRows();

    appendTabResultData(tabId, [[1], [2]]);
    appendTabResultData(tabId, [[3]]);

    expect(resultData?.getRows()).toBe(rows);
    expect(resultData?.getRows()).toEqual([[1], [2], [3]]);
  });

  it("removes the result source and completes its stream", () => {
    createTabResultData(tabId);
    const resultData = getTabResultData(tabId);
    const onComplete = vi.fn();
    resultData?.rowsChanged.subscribe({ complete: onComplete });

    deleteTabResultData(tabId);

    expect(getTabResultData(tabId)).toBeUndefined();
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it("waits longer between updates as the result grows", () => {
    vi.useFakeTimers();
    createTabResultData(tabId);
    const onChange = vi.fn();
    getTabResultData(tabId)?.rowsChanged.subscribe(onChange);
    const addRows = (count: number): void =>
      appendTabResultData(
        tabId,
        Array.from({ length: count }, () => []),
      );
    const expectUpdateAfter = (ms: number): void => {
      onChange.mockClear();
      vi.advanceTimersByTime(ms - 1);
      expect(onChange).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onChange).toHaveBeenCalledOnce();
    };

    addRows(1);
    addRows(1);
    expectUpdateAfter(50);
    addRows(9_998);
    // More rows don't put off an update
    addRows(100_000);
    expectUpdateAfter(200);
    addRows(1);
    expectUpdateAfter(2000);
  });

  it("shows waiting rows at once when asked, and only then", () => {
    vi.useFakeTimers();
    createTabResultData(tabId);
    const onChange = vi.fn();
    getTabResultData(tabId)?.rowsChanged.subscribe(onChange);

    appendTabResultData(tabId, [[1]]);
    flushTabResultData(tabId);
    flushTabResultData(tabId);
    vi.runAllTimers();

    expect(onChange).toHaveBeenCalledOnce();
  });
});
