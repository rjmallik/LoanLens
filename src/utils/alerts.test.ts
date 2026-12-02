import { describe, expect, it } from "vitest";
import type { Loan, ScoredLoan } from "../types";
import { scoreLoan } from "./risk";
import { deriveAlerts } from "./alerts";

/** Raw loan with every signal clean — derives no alerts. */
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

/** Attach the computed score fields deriveAlerts expects. */
function scored(loan: Loan): ScoredLoan {
  const assessment = scoreLoan(loan);
  return {
    ...loan,
    riskScore: assessment.score,
    status: assessment.status,
    primaryDriver: assessment.primaryDriver,
    explanations: assessment.explanations
  };
}

const SEVERITY_RANK = { HIGH: 0, MED: 1, LOW: 2 } as const;

describe("deriveAlerts", () => {
  it("raises a HIGH alert for a DSCR-breach loan, with a deterministic id", () => {
    const loan = scored(
      makeLoan({ id: "LN-TEST-2", dscr: { current: 1.05, covenant: 1.15 } })
    );
    const alerts = deriveAlerts([loan]);
    const breach = alerts.find((a) => a.id === "AL-LN-TEST-2-dscr-breach");
    expect(breach).toBeDefined();
    expect(breach?.severity).toBe("HIGH");
    expect(breach?.driver).toBe("Covenant Proximity");
    expect(breach?.loanId).toBe("LN-TEST-2");
  });

  it("raises a HIGH alert when payment points reach 20+, even with everything else clean", () => {
    const loan = scored(makeLoan({ id: "LN-TEST-3", paymentTrendDaysLate: [10, 12, 14, 16, 18] }));
    const alerts = deriveAlerts([loan]);
    const drift = alerts.find((a) => a.id === "AL-LN-TEST-3-payment-drift");
    expect(drift).toBeDefined();
    expect(drift?.severity).toBe("HIGH");
  });

  it("raises a HIGH alert when doc completeness is below 50%", () => {
    const loan = scored(
      makeLoan({
        id: "LN-TEST-4",
        docSignals: {
          loanAgreement: "MISSING",
          covenantSchedule: "MISSING",
          insuranceCertificate: "MISSING",
          borrowerFinancials: "MISSING"
        }
      })
    );
    const alerts = deriveAlerts([loan]);
    const docs = alerts.find((a) => a.id === "AL-LN-TEST-4-docs-missing");
    expect(docs).toBeDefined();
    expect(docs?.severity).toBe("HIGH");
    expect(docs?.driver).toBe("Document Gap");
  });

  it("raises only a MED alert for tight-but-passing DSCR headroom", () => {
    const loan = scored(
      makeLoan({ id: "LN-TEST-5", dscr: { current: 1.17, covenant: 1.15 } })
    );
    const alerts = deriveAlerts([loan]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].id).toBe("AL-LN-TEST-5-dscr-proximity");
    expect(alerts[0].severity).toBe("MED");
  });

  it("raises no HIGH alerts — and no alerts at all — for a clean loan", () => {
    const alerts = deriveAlerts([scored(makeLoan())]);
    expect(alerts).toHaveLength(0);
    expect(alerts.filter((a) => a.severity === "HIGH")).toHaveLength(0);
  });

  it("is deterministic: repeated calls give identical alerts and ids", () => {
    const loans = [
      scored(makeLoan({ id: "LN-TEST-2", dscr: { current: 1.05, covenant: 1.15 } })),
      scored(makeLoan({ id: "LN-TEST-3", paymentTrendDaysLate: [10, 12, 14, 16, 18] })),
      scored(makeLoan())
    ];
    const first = deriveAlerts(loans);
    const second = deriveAlerts(loans);
    expect(second).toEqual(first);
    expect(second.map((a) => a.id)).toEqual(first.map((a) => a.id));
  });

  it("gives every alert an id of the form AL-<loanId>-<ruleSlug>", () => {
    const loans = [
      scored(makeLoan({ id: "LN-TEST-2", dscr: { current: 1.05, covenant: 1.15 } })),
      scored(
        makeLoan({
          id: "LN-TEST-6",
          exposureUsd: 25_000_000,
          docSignals: {
            loanAgreement: "MISSING",
            covenantSchedule: "MISSING",
            insuranceCertificate: "MISSING",
            borrowerFinancials: "MISSING"
          }
        })
      )
    ];
    for (const alert of deriveAlerts(loans)) {
      expect(alert.id).toMatch(/^AL-[A-Za-z0-9-]+-[a-z-]+$/);
      expect(alert.id.startsWith(`AL-${alert.loanId}-`)).toBe(true);
    }
    const ids = deriveAlerts(loans).map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("sets dueBy after createdAt on every alert", () => {
    const loans = [
      scored(makeLoan({ id: "LN-TEST-2", dscr: { current: 1.05, covenant: 1.15 } })),
      scored(makeLoan({ id: "LN-TEST-3", paymentTrendDaysLate: [10, 12, 14, 16, 18] }))
    ];
    for (const alert of deriveAlerts(loans)) {
      expect(new Date(alert.dueBy).getTime()).toBeGreaterThan(new Date(alert.createdAt).getTime());
    }
  });

  it("references only loanIds from the input portfolio", () => {
    const loans = [
      scored(makeLoan({ id: "LN-TEST-2", dscr: { current: 1.05, covenant: 1.15 } })),
      scored(makeLoan({ id: "LN-TEST-3", paymentTrendDaysLate: [10, 12, 14, 16, 18] }))
    ];
    const ids = new Set(loans.map((l) => l.id));
    for (const alert of deriveAlerts(loans)) {
      expect(ids.has(alert.loanId)).toBe(true);
      expect(alert.status).toBe("OPEN");
    }
  });

  it("sorts HIGH before MED before LOW", () => {
    const loans = [
      scored(makeLoan({ id: "LN-TEST-5", dscr: { current: 1.17, covenant: 1.15 } })),
      scored(makeLoan({ id: "LN-TEST-2", dscr: { current: 1.05, covenant: 1.15 } })),
      scored(makeLoan({ id: "LN-TEST-7", exposureUsd: 22_000_000 }))
    ];
    const ranks = deriveAlerts(loans).map((a) => SEVERITY_RANK[a.severity]);
    for (let i = 1; i < ranks.length; i++) {
      expect(ranks[i]).toBeGreaterThanOrEqual(ranks[i - 1]);
    }
  });
});
