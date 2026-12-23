import { describe, expect, it } from "vitest";
import { generateQueryTitle } from "../../utils";

describe("generateQueryTitle", () => {
  it.each([
    ["SELECT * FROM customers", "customers"],
    ["select a from [my db].dbo.[Order Details] od", "Order Details"],
    ['SELECT 1 FROM "public"."users"', "users"],
    ["SELECT (SELECT MAX(a) FROM x) m, EXTRACT(year FROM d) FROM t", "t"],
    ["SELECT * FROM (SELECT * FROM inner_t) s", "inner_t"],
    ["WITH c AS (SELECT * FROM source) SELECT * FROM c", "source"],
    ["-- FROM a\nSELECT 'FROM b' FROM #temp", "#temp"],
    ["SELECT 1 AS one", "SELECT 1 AS one"],
    ["EXEC dbo.report 1", "EXEC dbo.report 1"],
    ["DELETE FROM t WHERE a = 1", "DELETE FROM t WHERE"],
    ["SELECT * FROM", "SELECT * FROM"],
    ["", "Empty Query"],
  ])("names %s", (query, title) => {
    expect(generateQueryTitle(query)).toBe(title);
  });
});
