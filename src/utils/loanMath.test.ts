import { describe, expect, it } from "vitest";
import {
  amortizationSchedule,
  balanceAfterPayments,
  expectedLoss,
  lgdFromLtv,
  monthlyPayment,
  pdFromScore,
  totalInterestRemaining
} from "./loanMath";

describe("monthlyPayment", () => {
  it("matches the known case: $100,000 at 6% over 30 years ≈ $599.55", () => {
    expect(monthlyPayment(100_000, 6, 360)).toBeCloseTo(599.55, 0);
    expect(Math.abs(monthlyPayment(100_000, 6, 360) - 599.55)).toBeLessThan(0.5);
  });

  it("is principal / months at a 0% rate", () => {
    expect(monthlyPayment(120_000, 0, 120)).toBe(1000);
  });

  it("rises with the rate and is 0 for a non-positive term or principal", () => {
    expect(monthlyPayment(100_000, 12, 360)).toBeGreaterThan(monthlyPayment(100_000, 6, 360));
    expect(monthlyPayment(100_000, 6, 0)).toBe(0);
    expect(monthlyPayment(0, 6, 360)).toBe(0);
  });
});

describe("balanceAfterPayments", () => {
  it("is the full principal before any payment and ~0 at the end of term", () => {
    expect(balanceAfterPayments(100_000, 6, 360, 0)).toBe(100_000);
    expect(balanceAfterPayments(100_000, 6, 360, 360)).toBe(0);
    expect(Math.abs(balanceAfterPayments(100_000, 6, 360, 360))).toBeLessThan(1);
  });

  it("decreases monotonically as payments are made", () => {
    const b0 = balanceAfterPayments(100_000, 6, 360, 0);
    const b60 = balanceAfterPayments(100_000, 6, 360, 60);
    const b120 = balanceAfterPayments(100_000, 6, 360, 120);
    expect(b60).toBeLessThan(b0);
    expect(b120).toBeLessThan(b60);
    expect(b120).toBeGreaterThan(0);
  });

  it("amortises linearly at a 0% rate", () => {
    expect(balanceAfterPayments(120_000, 0, 120, 60)).toBe(60_000);
  });
});

describe("totalInterestRemaining", () => {
  it("is 0 at a 0% rate and equals payment * months - principal otherwise", () => {
    expect(totalInterestRemaining(100_000, 0, 360)).toBe(0);
    const expected = monthlyPayment(100_000, 6, 360) * 360 - 100_000;
    expect(totalInterestRemaining(100_000, 6, 360)).toBeCloseTo(expected, 0);
    expect(totalInterestRemaining(100_000, 6, 360)).toBeGreaterThan(0);
  });

  it("is 0 for a non-positive principal or term", () => {
    expect(totalInterestRemaining(0, 6, 360)).toBe(0);
    expect(totalInterestRemaining(100_000, 6, 0)).toBe(0);
  });
});

describe("pdFromScore", () => {
  it("increases monotonically with the risk score", () => {
    expect(pdFromScore(10)).toBeLessThan(pdFromScore(50));
    expect(pdFromScore(50)).toBeLessThan(pdFromScore(90));
  });

  it("is clamped to [0.002, 0.85] for every score in 0..100", () => {
    for (let score = 0; score <= 100; score += 5) {
      const pd = pdFromScore(score);
      expect(pd).toBeGreaterThanOrEqual(0.002);
      expect(pd).toBeLessThanOrEqual(0.85);
    }
    expect(pdFromScore(0)).toBeGreaterThanOrEqual(0.002);
    expect(pdFromScore(100)).toBeLessThanOrEqual(0.85);
  });

  it("maps the midpoint score 55 to a 50% default probability", () => {
    expect(pdFromScore(55)).toBeCloseTo(0.5, 2);
  });
});

describe("lgdFromLtv", () => {
  it("stays inside the 0.35..0.65 band", () => {
    for (const ltv of [0, 0.4, 0.5, 0.6, 0.7, 0.8, 0.95, 1.2]) {
      const lgd = lgdFromLtv(ltv);
      expect(lgd).toBeGreaterThanOrEqual(0.35);
      expect(lgd).toBeLessThanOrEqual(0.65);
    }
  });

  it("rises with leverage and defaults to the midpoint with no LTV", () => {
    expect(lgdFromLtv(0.5)).toBeLessThan(lgdFromLtv(0.9));
    expect(lgdFromLtv(0.5)).toBe(0.35);
    expect(lgdFromLtv(0.65)).toBe(0.45);
    expect(lgdFromLtv(0.75)).toBe(0.55);
    expect(lgdFromLtv(0.9)).toBe(0.65);
    expect(lgdFromLtv(undefined)).toBe(0.45);
  });
});

describe("expectedLoss", () => {
  it("equals PD * LGD * exposure", () => {
    const exposure = 1_000_000;
    const score = 50;
    const ltv = 0.7;
    const expected = pdFromScore(score) * lgdFromLtv(ltv) * exposure;
    expect(expectedLoss(exposure, score, ltv)).toBeCloseTo(expected, 6);
  });

  it("is 0 on zero exposure and rises with the score", () => {
    expect(expectedLoss(0, 80, 0.8)).toBe(0);
    expect(expectedLoss(1_000_000, 80, 0.7)).toBeGreaterThan(expectedLoss(1_000_000, 20, 0.7));
  });
});

describe("amortizationSchedule", () => {
  it("has one row per month, a near-constant payment, and a ~0 final balance", () => {
    const schedule = amortizationSchedule(100_000, 6, 360);
    expect(schedule).toHaveLength(360);
    expect(schedule[0].month).toBe(1);
    expect(schedule[359].month).toBe(360);
    expect(schedule[0].payment).toBeCloseTo(599.55, 0);
    const payments = schedule.map((r) => r.payment);
    expect(Math.max(...payments) - Math.min(...payments)).toBeLessThan(2);
    expect(Math.abs(schedule[359].balance)).toBeLessThan(1);
  });

  it("charges the first month's interest on the full principal and pays the balance down", () => {
    const schedule = amortizationSchedule(100_000, 6, 360);
    expect(schedule[0].interest).toBeCloseTo(500, 0);
    for (let i = 1; i < schedule.length; i++) {
      expect(schedule[i].balance).toBeLessThanOrEqual(schedule[i - 1].balance);
    }
    expect(schedule[0].principal).toBeGreaterThan(0);
  });

  it("is flat at a 0% rate: payment = principal / months, final balance 0", () => {
    const schedule = amortizationSchedule(120_000, 0, 12);
    expect(schedule).toHaveLength(12);
    expect(schedule.every((r) => r.payment === 10_000)).toBe(true);
    expect(schedule[11].balance).toBe(0);
  });

  it("is empty for a non-positive term or principal", () => {
    expect(amortizationSchedule(100_000, 6, 0)).toEqual([]);
    expect(amortizationSchedule(0, 6, 360)).toEqual([]);
  });
});
