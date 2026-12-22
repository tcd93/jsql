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
