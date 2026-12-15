import { describe, expect, it } from "vitest";
import { normalizeUsdInput, parseUsdInput } from "./currencyInput";

describe("USD payment input", () => {
  it("keeps whole dollar amounts exact", () => {
    expect(normalizeUsdInput("40")).toBe("40.00");
    expect(parseUsdInput("40")).toBe(40);
  });

  it("rounds floating point noise to cents", () => {
    expect(normalizeUsdInput("39.999999999")).toBe("40.00");
  });

  it("accepts a decimal comma without storing binary noise", () => {
    expect(normalizeUsdInput("40,25")).toBe("40.25");
  });
});
describe("payment cents", () => {
  it.each(["-10", "10e3", "0x20", "2,5.1", "Infinity", "9007199254740993"])("rejects %s", input => {
    expect(parseUsdInput(input)).toBe(0);
  });
  it("rounds decimal half cents consistently in both languages", () => {
    expect(normalizeUsdInput("10.075")).toBe("10.08");
    expect(parseUsdInput("10,075")).toBe(10.08);
    expect(parseUsdInput(".005")).toBe(0.01);
  });
});
