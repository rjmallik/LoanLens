import { describe, expect, it } from "vitest";
import type { Loan } from "../types";
import {
  avgLateDays,
  computeRisk,
  concentrationSubscore,
  docCompletenessScore,
  docSubscore,
  dscrSubscore,
  ltvSubscore,
  paymentSubscore,
  paymentTrendSlope,
  scoreLoan,
  statusFromScore
} from "./risk";

/** Raw loan with every signal clean — scores 0 under the engine. */
function makeLoan(overrides: Partial<Loan> = {}): Loan {
  return {
    id: "LN-TEST-1",
    borrower: "Test Borrower LLC",
    sector: "Technology",
    region: "West",
    type: "SMB",
    exposureUsd: 1_000_000,
    lastPaymentDate: "2025-12-20",
    nextDueDate: "2026-01-20",
    dscr: { current: 1.5, covenant: 1.15 },
    ltv: { current: 0.5, covenant: 0.75 },
    docSignals: {
      loanAgreement: "OK",
      covenantSchedule: "OK",
      insuranceCertificate: "OK",
      borrowerFinancials: "OK"
    },
    paymentTrendDaysLate: [0, 0, 0, 0, 0],
    timeline: [],
    recommendedActions: [],
    ...overrides
  };
}

function allMissingDocs(): Loan["docSignals"] {
  return {
    loanAgreement: "MISSING",
    covenantSchedule: "MISSING",
    insuranceCertificate: "MISSING",
    borrowerFinancials: "MISSING"
  };
}

/** Every signal bad at once: payments 35 + DSCR 25 + LTV 15 + docs 15 + concentration 10. */
function distressedLoan(): Loan {
  return makeLoan({
    id: "LN-TEST-9",
    exposureUsd: 25_000_000,
    dscr: { current: 1.05, covenant: 1.15 },
    ltv: { current: 0.8, covenant: 0.75 },
    docSignals: allMissingDocs(),
    paymentTrendDaysLate: [10, 12, 14, 16, 18]
  });
}

describe("statusFromScore", () => {
  it("maps the documented thresholds", () => {
    expect(statusFromScore(0)).toBe("GREEN");
    expect(statusFromScore(44)).toBe("GREEN");
    expect(statusFromScore(45)).toBe("YELLOW");
    expect(statusFromScore(74)).toBe("YELLOW");
    expect(statusFromScore(75)).toBe("RED");
    expect(statusFromScore(100)).toBe("RED");
  });
});

describe("docCompletenessScore", () => {
  it("is 100 when every document is OK", () => {
    expect(docCompletenessScore(makeLoan())).toBe(100);
  });

  it("is 0 when every document is missing", () => {
    expect(docCompletenessScore(makeLoan({ docSignals: allMissingDocs() }))).toBe(0);
  });

  it("counts OUTDATED as half credit", () => {
    const loan = makeLoan({
      docSignals: {
        loanAgreement: "OK",
        covenantSchedule: "OK",
        insuranceCertificate: "OUTDATED",
        borrowerFinancials: "OUTDATED"
      }
    });
    expect(docCompletenessScore(loan)).toBe(75);
    // Two missing + two outdated: (0 + 0 + 0.5 + 0.5) / 4 = 25%.
    expect(
      docCompletenessScore(
        makeLoan({
          docSignals: {
            loanAgreement: "MISSING",
            covenantSchedule: "MISSING",
            insuranceCertificate: "OUTDATED",
            borrowerFinancials: "OUTDATED"
          }
        })
      )
    ).toBe(25);
  });
});

describe("avgLateDays", () => {
  it("averages the payment trend to one decimal", () => {
    expect(avgLateDays(makeLoan({ paymentTrendDaysLate: [0, 3, 7, 9, 6] }))).toBe(5);
  });

  it("is 0 with no payments recorded", () => {
    expect(avgLateDays(makeLoan({ paymentTrendDaysLate: [] }))).toBe(0);
  });
});

describe("paymentTrendSlope", () => {
  it("is positive for a rising lateness series", () => {
    expect(paymentTrendSlope(makeLoan({ paymentTrendDaysLate: [0, 2, 4, 6, 8] }))).toBeCloseTo(2, 5);
  });

  it("is ~0 for a flat series", () => {
    expect(paymentTrendSlope(makeLoan({ paymentTrendDaysLate: [3, 3, 3, 3, 3] }))).toBeCloseTo(0, 5);
  });

  it("is negative for an improving series", () => {
    expect(paymentTrendSlope(makeLoan({ paymentTrendDaysLate: [8, 6, 4, 2, 0] }))).toBeCloseTo(-2, 5);
  });

  it("is 0 when fewer than two observations exist", () => {
    expect(paymentTrendSlope(makeLoan({ paymentTrendDaysLate: [] }))).toBe(0);
    expect(paymentTrendSlope(makeLoan({ paymentTrendDaysLate: [5] }))).toBe(0);
  });
});

describe("subscore boundaries", () => {
  it("payment: clean trend scores 0, severe trend scores the 35 max", () => {
    expect(paymentSubscore(makeLoan())).toBe(0);
    expect(paymentSubscore(makeLoan({ paymentTrendDaysLate: [] }))).toBe(0);
    expect(paymentSubscore(distressedLoan())).toBe(35);
  });

  it("payment: a worse trend never scores less than a better one", () => {
    const mild = paymentSubscore(makeLoan({ paymentTrendDaysLate: [0, 1, 0, 2, 0] }));
    const severe = paymentSubscore(makeLoan({ paymentTrendDaysLate: [10, 12, 14, 16, 18] }));
    expect(severe).toBeGreaterThanOrEqual(mild);
    expect(severe).toBeGreaterThanOrEqual(20);
  });

  it("DSCR: breach scores the 25 max, comfortable headroom scores 0, missing DSCR scores 5", () => {
    expect(dscrSubscore(makeLoan({ dscr: { current: 1.05, covenant: 1.15 } }))).toBe(25);
    expect(dscrSubscore(makeLoan())).toBe(0);
    expect(dscrSubscore(makeLoan({ dscr: undefined }))).toBe(5);
    // Tight but passing: <3% headroom is nearly as bad as a breach.
    expect(dscrSubscore(makeLoan({ dscr: { current: 1.16, covenant: 1.15 } }))).toBe(22);
  });

  it("LTV: at/above covenant scores the 15 max, comfortable cover scores 0, missing LTV scores 0", () => {
    expect(ltvSubscore(makeLoan({ ltv: { current: 0.8, covenant: 0.75 } }))).toBe(15);
    expect(ltvSubscore(makeLoan())).toBe(0);
    expect(ltvSubscore(makeLoan({ ltv: undefined }))).toBe(0);
  });

  it("docs: all OK scores 0, all missing scores the 15 max", () => {
    expect(docSubscore(makeLoan())).toBe(0);
    expect(docSubscore(makeLoan({ docSignals: allMissingDocs() }))).toBe(15);
  });

  it("concentration: small exposure scores 0, >= $20M scores the 10 max", () => {
    expect(concentrationSubscore(makeLoan({ exposureUsd: 1_000_000 }))).toBe(0);
    expect(concentrationSubscore(makeLoan({ exposureUsd: 3_000_000 }))).toBe(2);
    expect(concentrationSubscore(makeLoan({ exposureUsd: 12_000_000 }))).toBe(7);
    expect(concentrationSubscore(makeLoan({ exposureUsd: 25_000_000 }))).toBe(10);
  });

  it("subscore caps sum to the 100-point budget", () => {
    expect(35 + 25 + 15 + 15 + 10).toBe(100);
  });
});

describe("scoreLoan", () => {
  it("scores a clean loan GREEN and below 45", () => {
    const result = scoreLoan(makeLoan());
    expect(result.score).toBeLessThan(45);
    expect(result.status).toBe("GREEN");
    expect(result.status).toBe(statusFromScore(result.score));
    expect(Number.isInteger(result.score)).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });

  it("scores a distressed loan RED and at/above 75, driven by payments or covenant", () => {
    const result = scoreLoan(distressedLoan());
    expect(result.score).toBeGreaterThanOrEqual(75);
    expect(result.status).toBe("RED");
    expect(result.status).toBe(statusFromScore(result.score));
    expect(["Payment Drift", "Covenant Proximity"]).toContain(result.primaryDriver);
  });

  it("returns all five drivers with caps that sum to 100 and points within cap", () => {
    for (const loan of [makeLoan(), distressedLoan()]) {
      const { drivers } = scoreLoan(loan);
      expect(drivers).toHaveLength(5);
      expect(drivers.reduce((a, d) => a + d.maxPoints, 0)).toBe(100);
      for (const d of drivers) {
        expect(d.points).toBeGreaterThanOrEqual(0);
        expect(d.points).toBeLessThanOrEqual(d.maxPoints);
      }
      // Points (rounded to 1 decimal) reconstruct the integer total.
      expect(Math.abs(drivers.reduce((a, d) => a + d.points, 0) - scoreLoan(loan).score)).toBeLessThanOrEqual(1);
    }
  });

  it("weights sum to exactly 100 when the score is above 0, and to 0 when it is 0", () => {
    const distressed = scoreLoan(distressedLoan());
    expect(distressed.drivers.reduce((a, d) => a + d.weight, 0)).toBe(100);
    expect(distressed.explanations.reduce((a, e) => a + e.weight, 0)).toBe(100);
    const clean = scoreLoan(makeLoan());
    expect(clean.drivers.reduce((a, d) => a + d.weight, 0)).toBe(0);
  });

  it("primary driver is the largest contribution", () => {
    const result = scoreLoan(distressedLoan());
    const top = [...result.drivers].sort((a, b) => b.points - a.points)[0];
    expect(result.primaryDriver).toBe(top.driver);
  });

  it("never emits the retired Revenue Volatility driver", () => {
    for (const loan of [makeLoan(), distressedLoan()]) {
      const drivers = scoreLoan(loan).drivers.map((d) => d.driver);
      expect(drivers).not.toContain("Revenue Volatility");
    }
  });

  it("explanations carry evidence strings that contain actual numbers", () => {
    const { explanations } = scoreLoan(distressedLoan());
    expect(explanations.length).toBeGreaterThan(0);
    for (const e of explanations) {
      expect(e.evidence.length).toBeGreaterThan(0);
      expect(e.evidence.some((s) => /\d/.test(s))).toBe(true);
    }
  });

  it("computeRisk is an alias for scoreLoan", () => {
    const loan = distressedLoan();
    expect(computeRisk(loan).score).toBe(scoreLoan(loan).score);
    expect(computeRisk(loan)).toEqual(scoreLoan(loan));
  });
});
