import { describe, expect, it } from "vitest";
import type { Loan } from "../types";
import { LOANS } from "./loans";
import * as loansModule from "./loans";
import { ALERTS } from "./alerts";
import { scoreLoan, statusFromScore } from "../utils/risk";
import { deriveAlerts } from "../utils/alerts";

// Prefer the exported raw inputs; if a future refactor drops them, strip
// the derived fields off LOANS and re-derive from those instead.
const LOAN_INPUTS: Loan[] =
  (loansModule as { LOAN_INPUTS?: Loan[] }).LOAN_INPUTS ??
  LOANS.map(({ riskScore: _riskScore, status: _status, primaryDriver: _primaryDriver, explanations: _explanations, ...raw }) => raw);

describe("portfolio data", () => {
  it("ships at least 7 seed loans", () => {
    expect(LOANS.length).toBeGreaterThanOrEqual(7);
    expect(LOAN_INPUTS.length).toBe(LOANS.length);
  });

  it("has a unique id per loan", () => {
    const ids = LOANS.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("derives every loan's score, status and primary driver from its raw signals", () => {
    for (const loan of LOANS) {
      const raw = LOAN_INPUTS.find((l) => l.id === loan.id);
      expect(raw).toBeDefined();
      const assessment = scoreLoan(raw as Loan);
      expect(loan.riskScore).toBe(assessment.score);
      expect(loan.status).toBe(assessment.status);
      expect(loan.status).toBe(statusFromScore(loan.riskScore));
      expect(loan.primaryDriver).toBe(assessment.primaryDriver);
      expect(loan.explanations).toEqual(assessment.explanations);
    }
  });

  it("keeps every risk score an integer in 0..100", () => {
    for (const loan of LOANS) {
      expect(Number.isInteger(loan.riskScore)).toBe(true);
      expect(loan.riskScore).toBeGreaterThanOrEqual(0);
      expect(loan.riskScore).toBeLessThanOrEqual(100);
    }
  });

  it("gives every scored loan explanation weights summing to 100 (or no explanations at score 0)", () => {
    for (const loan of LOANS) {
      const weightSum = loan.explanations.reduce((a, e) => a + e.weight, 0);
      if (loan.riskScore > 0) {
        expect(weightSum).toBe(100);
      } else {
        expect(loan.explanations).toHaveLength(0);
      }
    }
  });

  it("never uses the retired Revenue Volatility driver", () => {
    for (const loan of LOANS) {
      expect(loan.primaryDriver).not.toBe("Revenue Volatility");
    }
  });

  it("reports total exposure as the sum of the raw inputs", () => {
    const total = LOAN_INPUTS.reduce((a, l) => a + l.exposureUsd, 0);
    expect(
      (loansModule as { PORTFOLIO_TOTAL_EXPOSURE?: number }).PORTFOLIO_TOTAL_EXPOSURE
    ).toBe(total);
  });
});

describe("derived alerts", () => {
  it("is exactly deriveAlerts(LOANS) — no hardcoded alert list", () => {
    expect(ALERTS).toEqual(deriveAlerts(LOANS));
  });

  it("references only loans in the portfolio, with unique deterministic ids", () => {
    const ids = new Set(LOANS.map((l) => l.id));
    const alertIds = ALERTS.map((a) => a.id);
    expect(new Set(alertIds).size).toBe(alertIds.length);
    for (const alert of ALERTS) {
      expect(ids.has(alert.loanId)).toBe(true);
      expect(alert.id).toMatch(/^AL-[A-Za-z0-9-]+-[a-z-]+$/);
      expect(new Date(alert.dueBy).getTime()).toBeGreaterThan(
        new Date(alert.createdAt).getTime()
      );
    }
  });
});
