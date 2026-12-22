import { describe, expect, it } from "vitest";
import { formatCell } from "./formatUtils";

describe("formatCell", () => {
  it("preserves SQL date values without timezone conversion", () => {
    expect(formatCell("2025-02-20T00:00:00", "Date")).toBe("2025-02-20");
  });

  it.each([
    ["2025-02-20T14:35:12.1234567", "2025-02-20 14:35:12.1234567"],
    ["2025-02-20 14:35:12.120000", "2025-02-20 14:35:12.12"],
    ["2025-02-20T14:35:12.000", "2025-02-20 14:35:12"],
    ["2025-02-20T14:35:10", "2025-02-20 14:35:10"],
  ])("preserves SQL datetime %s", (value, expected) => {
    expect(formatCell(value, "DateTime")).toBe(expected);
  });

  it.each([
    [0.001234, "Decimal", "0.001234"],
    [1234.5, "Decimal", "1,234.50"],
    ["-12345678901234567890.123456789", "Decimal", "-12,345,678,901,234,567,890.123456789"],
    ["0.00", "numeric", "0.00"],
    [0.00001234, "Float", "0.00001234"],
    [1234567.891234, "Float", "1,234,567.891234"],
    [1.5e-30, "Float", "1.5e-30"],
    ["9223372036854775807", "BigInt", "9223372036854775807"],
    [42, "Int", "42"],
  ])("shows every digit of %s (%s)", (value, type, expected) => {
    expect(formatCell(value, type)).toBe(expected);
  });

  it("shows objects as JSON instead of null", () => {
    expect(formatCell({ a: [1] }, "json")).toBe('{"a":[1]}');
    expect(formatCell(null, "json")).toBeNull();
  });

  it("displays timezone-qualified timestamps in local time", () => {
    const instant = new Date("2026-11-01T17:12:38.942Z");
    const pad = (part: number): string => String(part).padStart(2, "0");
    const expected = `${String(instant.getFullYear()).padStart(4, "0")}-${pad(
      instant.getMonth() + 1,
    )}-${pad(instant.getDate())} ${pad(instant.getHours())}:${pad(
      instant.getMinutes(),
    )}:${pad(instant.getSeconds())}.942`;

    expect(
      formatCell("2026-11-01T17:12:38.942Z", "TIMESTAMP"),
    ).toBe(expected);
  });

  it("returns unrecognized datetime values unchanged", () => {
    expect(formatCell("not-a-date", "DateTime")).toBe("not-a-date");
  });
});
