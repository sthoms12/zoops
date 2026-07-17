import { describe, expect, test } from "bun:test";
import { boundedInteger } from "./request-utils";

describe("bounded integer query parameters", () => {
  test("uses defaults for missing, malformed, decimal, and non-finite values", () => {
    expect(boundedInteger(undefined, 100, 1, 500)).toBe(100);
    expect(boundedInteger("abc", 100, 1, 500)).toBe(100);
    expect(boundedInteger("2.5", 100, 1, 500)).toBe(100);
    expect(boundedInteger("Infinity", 100, 1, 500)).toBe(100);
  });

  test("clamps valid integers to the configured range", () => {
    expect(boundedInteger("-5", 100, 1, 500)).toBe(1);
    expect(boundedInteger("25", 100, 1, 500)).toBe(25);
    expect(boundedInteger("900", 100, 1, 500)).toBe(500);
  });
});
