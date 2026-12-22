import { describe, expect, it } from "vitest";
import { parseExactJson } from "../../utils/exactJson";

describe("parseExactJson", () => {
  it("keeps only the numbers that JavaScript would round as strings", () => {
    expect(
      parseExactJson(
        "[9007199254740993,-9223372036854775808,9007199254740991,0.12345678901234567890,1.100000000000000000,0.30000000000000004,1E+20,42,\"9007199254740993\",null]",
      ),
    ).toEqual([
      "9007199254740993",
      "-9223372036854775808",
      9007199254740991,
      "0.12345678901234567890",
      1.1,
      0.30000000000000004,
      1e20,
      42,
      "9007199254740993",
      null,
    ]);
  });

  it("parses ordinary messages and rejects malformed ones", () => {
    expect(parseExactJson('{"rows":[[1,"a"]]}')).toEqual({ rows: [[1, "a"]] });
    expect(() => parseExactJson("{1234567890123456")).toThrow(SyntaxError);
  });
});
