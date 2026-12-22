import { describe, expect, it, vi } from "vitest";
import { resultTypes } from "../../services/connection/providers/PostgresService";

vi.mock("vscode", () => ({}));
vi.mock("../../services/connection/index", () => ({
  ConnectionService: class {},
}));

describe("PostgreSQL result types", () => {
  it.each([
    ["jsonb", 3802, '{"a": [1, 2]}'],
    ["int4 array", 1007, "{1,2}"],
    ["date", 1082, "2025-02-20"],
    ["timestamp", 1114, "2025-02-20 14:35:12.123456"],
    ["int8", 20, "9007199254740993"],
  ])("keeps the text of %s", (_name, id, text) => {
    expect(resultTypes.getTypeParser(id)(text)).toBe(text);
  });

  it("parses numbers and booleans", () => {
    expect(resultTypes.getTypeParser(23)("7")).toBe(7);
    expect(resultTypes.getTypeParser(16)("t")).toBe(true);
  });
});
