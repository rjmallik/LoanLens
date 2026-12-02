export type LoanStatus = "GREEN" | "YELLOW" | "RED";

export type RiskDriver =
  | "Payment Drift"
  | "Covenant Proximity"
  | "Document Gap"
  | "Liquidity Stress"
  | "Revenue Volatility"
  | "Concentration Risk";

// NOTE: "Revenue Volatility" is retired as a scored driver. It was
// unmeasurable from the signals stored on a loan (no revenue series is
// captured), so scoreLoan never emits it. It stays in the union only so
// older stored values / filters keep typechecking.

/**
 * Raw loan input. A Loan carries only observed signals — no derived
 * numbers. riskScore / status / primaryDriver / explanations are
 * computed by scoreLoan() in ../utils/risk and live on ScoredLoan.
 */
export type Loan = {
  id: string;
  borrower: string;
  sector: string;
  region: string;
  type: "SMB" | "CRE" | "Syndicated";
  exposureUsd: number;
  lastPaymentDate: string; // ISO
  nextDueDate: string; // ISO
  dscr?: { current: number; covenant: number };
  ltv?: { current: number; covenant: number };
  docSignals: {
    loanAgreement: "OK" | "MISSING";
    covenantSchedule: "OK" | "MISSING";
    insuranceCertificate: "OK" | "MISSING" | "OUTDATED";
    borrowerFinancials: "OK" | "OUTDATED" | "MISSING";
  };
  paymentTrendDaysLate: number[]; // recent payments lateness in days
  timeline: { date: string; label: string; severity?: "INFO" | "WARN" | "RISK" }[];
  recommendedActions: {
    id: string;
    title: string;
    owner: "Loan Officer" | "Credit Risk" | "Compliance";
    dueDate: string; // ISO
  }[];
  annualRatePct?: number; // nominal annual interest rate, e.g. 7.5
  remainingTermMonths?: number;
};

/** One scored driver's contribution to the total risk score. */
export type RiskDriverContribution = {
  driver: RiskDriver;
  label: string;
  points: number; // subscore points contributed (rounded to 1 decimal)
  maxPoints: number; // subscore cap for this driver
  weight: number; // share of the total score, 0..100; weights sum to exactly 100
  evidence: string[];
};

/** An explanation is a contribution reduced to label + weight + evidence. */
export type RiskExplanation = {
  label: string;
  weight: number; // 0..100, sums to exactly 100 across explanations
  evidence: string[];
};

export type RiskAssessment = {
  score: number; // 0..100
  status: LoanStatus;
  primaryDriver: RiskDriver;
  drivers: RiskDriverContribution[];
  explanations: RiskExplanation[];
};

/** A Loan with its derived risk assessment attached. */
export type ScoredLoan = Loan & {
  riskScore: number; // 0..100
  status: LoanStatus;
  primaryDriver: RiskDriver;
  explanations: RiskExplanation[];
};

export type AlertSeverity = "HIGH" | "MED" | "LOW";
export type AlertStatus = "OPEN" | "RESOLVED";

export type Alert = {
  id: string;
  loanId: string;
  severity: AlertSeverity;
  status: AlertStatus;
  driver: RiskDriver;
  title: string;
  whyItMatters: string;
  evidence: string;
  createdAt: string; // ISO
  dueBy: string; // ISO
  assignee: "Loan Officer" | "Credit Risk" | "Compliance";
};
