import { describe, expect, it } from "vitest";
import { convert, rateOn, type Rates } from "./fx";

const rates: Rates = {
  "2025-11-20": { GBP: 0.8815, USD: 1.1514 },
  "2025-11-21": { GBP: 0.8803, USD: 1.152 },
  "2025-11-24": { GBP: 0.8804, USD: 1.1544 },
};

describe("rateOn", () => {
  it("uses the day's rate, the last one before a weekend, or the first one after", () => {
    expect(rateOn(rates, "2025-11-21", "GBP")).toBe(0.8803);
    expect(rateOn(rates, "2025-11-23", "GBP")).toBe(0.8803); // Sunday: Friday's
    expect(rateOn(rates, "2025-11-01", "GBP")).toBe(0.8815); // before any: the first
    expect(rateOn(rates, "2025-11-21", "EUR")).toBe(1);
    expect(rateOn(rates, "2025-11-21", "JPY")).toBeUndefined();
  });
});

describe("convert", () => {
  it("goes through the euro at the day's rates", () => {
    expect(convert(100, "EUR", "GBP", "2025-11-21", rates)).toBeCloseTo(88.03);
    expect(convert(88.03, "GBP", "EUR", "2025-11-21", rates)).toBeCloseTo(100);
    expect(convert(100, "GBP", "USD", "2025-11-21", rates)).toBeCloseTo((100 / 0.8803) * 1.152);
    expect(convert(5, "GBP", "GBP", "2025-11-21", {})).toBe(5);
    expect(convert(5, "GBP", "JPY", "2025-11-21", rates)).toBeUndefined();
  });
});
