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

  it("waits longer between updates when the grid is slow to show them", () => {
    vi.useFakeTimers();
    createTabResultData(tabId);
    const resultData = getTabResultData(tabId);
    const onChange = vi.fn();
    resultData?.rowsChanged.subscribe(onChange);
    const expectUpdateAfter = (ms: number): void => {
      onChange.mockClear();
      appendTabResultData(tabId, [[1]]);
      vi.advanceTimersByTime(ms - 1);
      // More rows don't put off an update
      appendTabResultData(tabId, [[2]]);
      expect(onChange).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onChange).toHaveBeenCalledOnce();
    };
    const showAfter = (ms: number): void => {
      vi.advanceTimersByTime(ms);
      resultData?.updateShown();
    };

    expectUpdateAfter(50);
    showAfter(100);
    expectUpdateAfter(400);
    showAfter(5000);
    expectUpdateAfter(2000);
    showAfter(1);
    // Not the answer to an update
    showAfter(1000);
    expectUpdateAfter(50);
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
