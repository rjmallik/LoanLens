import type { Loan, ScoredLoan } from "../types";
import { scoreLoan } from "../utils/risk";

// Raw loan inputs: observed signals only. No riskScore, status,
// primaryDriver or explanations are stored here — those are derived by
// scoreLoan() (see ../utils/risk) and attached in LOANS below, so the
// numbers the UI shows can never drift from the underlying signals.
export const LOAN_INPUTS: Loan[] = [
  {
    id: "LN-1042",
    borrower: "Acme Logistics LLC",
    sector: "Transportation",
    region: "West",
    type: "SMB",
    exposureUsd: 4200000,
    lastPaymentDate: "2025-12-20",
    nextDueDate: "2026-01-20",
    dscr: { current: 1.18, covenant: 1.15 },
    ltv: { current: 0.71, covenant: 0.75 },
    docSignals: {
      loanAgreement: "OK",
      covenantSchedule: "OK",
      insuranceCertificate: "OUTDATED",
      borrowerFinancials: "OUTDATED"
    },
    paymentTrendDaysLate: [0, 3, 7, 9, 6],
    timeline: [
      { date: "2025-03-01", label: "Origination completed", severity: "INFO" },
      { date: "2025-06-15", label: "Quarterly covenant check passed", severity: "INFO" },
      { date: "2025-10-20", label: "Payment delay trend begins", severity: "WARN" },
      { date: "2025-12-15", label: "Insurance certificate expired", severity: "WARN" },
      { date: "2025-12-28", label: "Early warning: drift + covenant proximity", severity: "RISK" }
    ],
    recommendedActions: [
      { id: "A1", title: "Request updated insurance certificate", owner: "Compliance", dueDate: "2026-01-10" },
      { id: "A2", title: "Schedule covenant review call (DSCR)", owner: "Credit Risk", dueDate: "2026-01-12" },
      { id: "A3", title: "Send payment punctuality reminder + options", owner: "Loan Officer", dueDate: "2026-01-08" }
    ],
    annualRatePct: 8.75,
    remainingTermMonths: 36
  },
  {
    id: "LN-1099",
    borrower: "BlueOak Property Group",
    sector: "Commercial Real Estate",
    region: "Southwest",
    type: "CRE",
    exposureUsd: 12500000,
    lastPaymentDate: "2025-12-29",
    nextDueDate: "2026-01-29",
    dscr: { current: 1.22, covenant: 1.2 },
    ltv: { current: 0.76, covenant: 0.78 },
    docSignals: {
      loanAgreement: "OK",
      covenantSchedule: "OK",
      insuranceCertificate: "OK",
      borrowerFinancials: "OK"
    },
    paymentTrendDaysLate: [0, 0, 1, 0, 0],
    timeline: [
      { date: "2024-11-10", label: "Origination completed", severity: "INFO" },
      { date: "2025-07-10", label: "Rent roll update received", severity: "INFO" },
      { date: "2025-12-05", label: "Covenant proximity alert (DSCR)", severity: "WARN" }
    ],
    recommendedActions: [
      { id: "B1", title: "Run covenant stress test scenario", owner: "Credit Risk", dueDate: "2026-01-15" },
      { id: "B2", title: "Discuss refinance readiness plan", owner: "Loan Officer", dueDate: "2026-01-18" }
    ],
    annualRatePct: 7.5,
    remainingTermMonths: 48
  },
  {
    id: "LN-1120",
    borrower: "GreenFork Foods Co.",
    sector: "Manufacturing",
    region: "Midwest",
    type: "SMB",
    exposureUsd: 2800000,
    lastPaymentDate: "2025-12-27",
    nextDueDate: "2026-01-27",
    dscr: { current: 1.35, covenant: 1.15 },
    ltv: { current: 0.62, covenant: 0.75 },
    docSignals: {
      loanAgreement: "OK",
      covenantSchedule: "OK",
      insuranceCertificate: "OK",
      borrowerFinancials: "OUTDATED"
    },
    paymentTrendDaysLate: [0, 0, 0, 2, 0],
    timeline: [
      { date: "2025-02-14", label: "Origination completed", severity: "INFO" },
      { date: "2025-10-01", label: "Borrower revenue volatility detected", severity: "WARN" }
    ],
    recommendedActions: [
      { id: "C1", title: "Request updated financial statements (Q4)", owner: "Loan Officer", dueDate: "2026-01-14" }
    ],
    annualRatePct: 6.75,
    remainingTermMonths: 24
  },
  {
    id: "LN-1167",
    borrower: "Sunridge Clinics",
    sector: "Healthcare",
    region: "Northeast",
    type: "SMB",
    exposureUsd: 6100000,
    lastPaymentDate: "2025-12-10",
    nextDueDate: "2026-01-10",
    dscr: { current: 1.09, covenant: 1.15 },
    ltv: { current: 0.74, covenant: 0.78 },
    docSignals: {
      loanAgreement: "OK",
      covenantSchedule: "OK",
      insuranceCertificate: "MISSING",
      borrowerFinancials: "MISSING"
    },
    paymentTrendDaysLate: [4, 8, 12, 10, 15],
    timeline: [
      { date: "2025-01-05", label: "Origination completed", severity: "INFO" },
      { date: "2025-09-20", label: "Borrower missed reporting deadline", severity: "WARN" },
      { date: "2025-12-12", label: "Payment lateness escalated", severity: "RISK" }
    ],
    recommendedActions: [
      { id: "D1", title: "Escalate to risk committee review", owner: "Credit Risk", dueDate: "2026-01-07" },
      { id: "D2", title: "Request immediate borrower reporting package", owner: "Loan Officer", dueDate: "2026-01-06" },
      { id: "D3", title: "Resolve insurance documentation gap", owner: "Compliance", dueDate: "2026-01-06" }
    ],
    annualRatePct: 9.75,
    remainingTermMonths: 18
  },
  {
    id: "LN-1201",
    borrower: "NorthPeak Components",
    sector: "Technology",
    region: "West",
    type: "Syndicated",
    exposureUsd: 22000000,
    lastPaymentDate: "2025-12-31",
    nextDueDate: "2026-01-31",
    dscr: { current: 1.44, covenant: 1.2 },
    ltv: { current: 0.55, covenant: 0.75 },
    docSignals: {
      loanAgreement: "OK",
      covenantSchedule: "OK",
      insuranceCertificate: "OK",
      borrowerFinancials: "OK"
    },
    paymentTrendDaysLate: [0, 0, 0, 0, 0],
    timeline: [
      { date: "2024-09-01", label: "Origination completed", severity: "INFO" },
      { date: "2025-11-05", label: "Concentration exposure review", severity: "INFO" }
    ],
    recommendedActions: [{ id: "E1", title: "Reconfirm sector concentration limits", owner: "Credit Risk", dueDate: "2026-01-20" }],
    annualRatePct: 6.25,
    remainingTermMonths: 60
  },
  {
    id: "LN-1214",
    borrower: "CedarWorks Construction",
    sector: "Construction",
    region: "South",
    type: "SMB",
    exposureUsd: 3500000,
    lastPaymentDate: "2025-12-22",
    nextDueDate: "2026-01-22",
    dscr: { current: 1.28, covenant: 1.15 },
    ltv: { current: 0.68, covenant: 0.75 },
    docSignals: {
      loanAgreement: "OK",
      covenantSchedule: "MISSING",
      insuranceCertificate: "OK",
      borrowerFinancials: "OUTDATED"
    },
    paymentTrendDaysLate: [0, 1, 0, 2, 0],
    timeline: [
      { date: "2025-04-10", label: "Origination completed", severity: "INFO" },
      { date: "2025-12-02", label: "Covenant schedule missing", severity: "WARN" }
    ],
    recommendedActions: [
      { id: "F1", title: "Collect covenant schedule addendum", owner: "Compliance", dueDate: "2026-01-11" },
      { id: "F2", title: "Request refreshed borrower financials", owner: "Loan Officer", dueDate: "2026-01-13" }
    ],
    annualRatePct: 7.25,
    remainingTermMonths: 30
  },
  {
    id: "LN-1228",
    borrower: "Riverbend Retailers Inc.",
    sector: "Retail",
    region: "Southeast",
    type: "SMB",
    exposureUsd: 1900000,
    lastPaymentDate: "2025-12-18",
    nextDueDate: "2026-01-18",
    dscr: { current: 1.16, covenant: 1.15 },
    ltv: { current: 0.73, covenant: 0.75 },
    docSignals: {
      loanAgreement: "OK",
      covenantSchedule: "OK",
      insuranceCertificate: "OK",
      borrowerFinancials: "OUTDATED"
    },
    paymentTrendDaysLate: [2, 4, 6, 7, 8],
    timeline: [
      { date: "2025-05-01", label: "Origination completed", severity: "INFO" },
      { date: "2025-11-22", label: "Holiday season volatility flagged", severity: "WARN" },
      { date: "2025-12-23", label: "Early warning: increasing lateness", severity: "RISK" }
    ],
    recommendedActions: [
      { id: "G1", title: "Proactive borrower check-in (cashflow)", owner: "Loan Officer", dueDate: "2026-01-07" },
      { id: "G2", title: "Refresh financial statements + projections", owner: "Credit Risk", dueDate: "2026-01-14" }
    ],
    annualRatePct: 9.25,
    remainingTermMonths: 12
  }
];

/** Scored portfolio: every raw input run through the risk engine. */
export const LOANS: ScoredLoan[] = LOAN_INPUTS.map((loan) => {
  const assessment = scoreLoan(loan);
  return {
    ...loan,
    riskScore: assessment.score,
    status: assessment.status,
    primaryDriver: assessment.primaryDriver,
    explanations: assessment.explanations
  };
});

export const PORTFOLIO_TOTAL_EXPOSURE: number = LOAN_INPUTS.reduce(
  (acc, loan) => acc + loan.exposureUsd,
  0
);
