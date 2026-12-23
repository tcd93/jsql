import { describe, expect, it } from "vitest";
import { generateQueryTitle } from "../../utils";

describe("generateQueryTitle", () => {
  it.each([
    ["SELECT * FROM customers", "customers"],
    ["select a from [my db].dbo.[Order Details] od", "Order Details"],
    ['SELECT 1 FROM "public"."users"', "users"],
    ["SELECT (SELECT MAX(a) FROM x) m, EXTRACT(year FROM d) FROM t", "t +1"],
    ["SELECT * FROM (SELECT * FROM inner_t) s", "inner_t"],
    ["WITH c AS (SELECT * FROM source) SELECT * FROM c", "source"],
    ["-- FROM a\nSELECT 'FROM b' FROM #temp", "#temp"],
    ["SELECT * FROM a x JOIN dbo.b y ON x.i = y.i LEFT JOIN c ON 1 = 1", "a +2"],
    ["SELECT * FROM a x, b y WHERE x.i IN (1, 2)", "a +1"],
    ["SELECT * FROM a WITH (NOLOCK) JOIN dbo.a z ON 1 = 1 JOIN A q ON 1 = 1", "a +1"],
    ["SELECT * FROM a CROSS APPLY dbo.split(a.x, ',') s", "a +1"],
    ["SELECT * FROM a WHERE i IN (SELECT i FROM b)", "a +1"],
    ["SELECT * FROM a WHERE x IS DISTINCT FROM y ORDER BY 1, 2", "a"],
    ["SELECT * FROM a UNION ALL SELECT * FROM b", "a +1"],
    ["(SELECT * FROM a) UNION (SELECT * FROM b)", "a +1"],
    ["SELECT * FROM ((a JOIN b ON 1 = 1) JOIN c ON 1 = 1)", "a +2"],
    [
      "WITH r AS (SELECT * FROM a), t (x, y) AS (SELECT 1, 2 FROM b) SELECT * FROM r JOIN t ON 1 = 1",
      "a +1",
    ],
    ["SELECT * FROM (VALUES (1), (2)) AS v (x)", "v"],
    ["SELECT * FROM (VALUES (1)) v (x) JOIN a ON 1 = 1", "v +1"],
    ["DECLARE @i int = 1; SELECT * FROM a WHERE i = @i", "a"],
    ["DECLARE @i int = 1; SELECT @i AS one", "SELECT @i AS one"],
    ["IF EXISTS (SELECT 1 FROM x) SELECT * FROM a", "a"],
    ["BEGIN TRY SELECT * FROM a END TRY BEGIN CATCH THROW END CATCH", "a"],
    ["INSERT INTO a SELECT * FROM b", "INSERT INTO a SELECT"],
    ["SELECT 1 AS one", "SELECT 1 AS one"],
    ["EXEC dbo.report 1", "EXEC dbo.report 1"],
    ["DELETE FROM t WHERE a = 1", "DELETE FROM t WHERE"],
    ["SELECT * FROM", "SELECT * FROM"],
    ["", "Empty Query"],
  ])("names %s", (query, title) => {
    expect(generateQueryTitle(query)).toBe(title);
  });
});
