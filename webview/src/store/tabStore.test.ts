import { afterEach, describe, expect, it } from "vitest";
import { useTabStore } from "./tabStore";

describe("closeTab", () => {
  afterEach(() => useTabStore.getState().closeAllTabs());

  it("keeps the active tab when another one closes", () => {
    const { addTab, closeTab } = useTabStore.getState();
    ["a", "b", "c"].forEach((id) => addTab(`SELECT ${id}`, id, id));

    closeTab("a");
    expect(useTabStore.getState().activeTabId).toBe("c");
    closeTab("c");
    expect(useTabStore.getState().activeTabId).toBe("b");
  });
});

describe("addTab", () => {
  afterEach(() => useTabStore.getState().closeAllTabs());

  it("numbers the results of one query", () => {
    const { addTab } = useTabStore.getState();
    addTab("SELECT * FROM t", "q", "a");
    addTab("SELECT * FROM t", "q", "b");
    addTab("SELECT * FROM t", "q2", "c");

    expect(useTabStore.getState().tabs.map(({ title }) => title)).toEqual([
      "t",
      "t (2)",
      "t",
    ]);
  });
});
