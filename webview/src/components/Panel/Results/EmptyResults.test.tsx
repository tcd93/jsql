import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EmptyResults from "./EmptyResults";

const postMessage = vi.hoisted(() => vi.fn());
vi.mock("../../../utils/vscode", () => ({
  getVSCodeAPI: (): unknown => ({ postMessage }),
}));

describe("EmptyResults", () => {
  const container = document.createElement("div");
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    root = createRoot(container);
    act(() => root.render(<EmptyResults />));
  });

  afterEach(() => act(() => root.unmount()));

  it("sends the commands behind its buttons", () => {
    container
      .querySelectorAll("button")
      .forEach((button) => act(() => button.click()));

    expect(postMessage.mock.calls).toEqual([
      [{ type: "jSql.openEditor" }],
      [{ type: "jSql.chooseConnection" }],
    ]);
  });

  it("offers no commands while a query runs", () => {
    act(() => root.render(<EmptyResults isRunning />));

    expect(container.textContent).toContain("Running query");
    expect(container.querySelector("button")).toBeNull();
  });
});
