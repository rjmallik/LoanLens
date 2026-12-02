import type {
  Loan,
  LoanStatus,
  RiskAssessment,
  RiskDriver,
  RiskDriverContribution,
  RiskExplanation
} from "../types";

// ---------------------------------------------------------------------------
// Risk engine (derived, not hardcoded)
//
// Total score is 0..100, the sum of five capped subscores:
//   Payment drift      35 pts  — how late payments are, and whether the
//                                trend is worsening
//   DSCR proximity     25 pts  — distance of DSCR from its covenant
//   LTV proximity      15 pts  — distance of LTV from its covenant
//   Documentation      15 pts  — completeness of the loan package
//   Concentration      10 pts  — absolute single-name exposure
// statusFromScore maps the total: RED >= 75, YELLOW >= 45, else GREEN.
//
// NOTE: "Revenue Volatility" is retired as a scored driver. No revenue
// series is stored on a loan, so it was unmeasurable from the available
// signals; its old weight is not silently redistributed — the five
// measurable drivers above are the whole model.
// ---------------------------------------------------------------------------

export function statusFromScore(score: number): LoanStatus {
  if (score >= 75) return "RED";
  if (score >= 45) return "YELLOW";
  return "GREEN";
}

export function docCompletenessScore(loan: Loan): number {
  const signals = Object.values(loan.docSignals);
  const val = (s: string) => (s === "OK" ? 1 : s === "OUTDATED" ? 0.5 : 0);
  const sum = signals.reduce((acc, s) => acc + val(s), 0);
  return Math.round((sum / signals.length) * 100);
}

export function avgLateDays(loan: Loan): number {
  if (!loan.paymentTrendDaysLate.length) return 0;
  const sum = loan.paymentTrendDaysLate.reduce((a, b) => a + b, 0);
  return Math.round((sum / loan.paymentTrendDaysLate.length) * 10) / 10;
}

/**
 * Least-squares slope of lateness (days) per payment, over the recorded
 * payment trend. Positive = payments are getting later. 0 when fewer
 * than 2 observations (no trend can be estimated).
 */
export function paymentTrendSlope(loan: Loan): number {
  const y = loan.paymentTrendDaysLate;
  const n = y.length;
  if (n < 2) return 0;
  const meanX = (n - 1) / 2;
  const meanY = y.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - meanX) * (y[i] - meanY);
    den += (i - meanX) * (i - meanX);
  }
  if (den === 0) return 0;
  return Math.round((num / den) * 100) / 100;
}

// Payment (max 35): min(avgLate/8, 1) * 25 — average lateness, saturating
// at 8 days (averaging 8+ days late across recent payments is a severe
// delinquency signal, not a mild one) — plus min(maxLate/15, 1) * 5 for
// the worst single payment, plus up to 5 when lateness is trending worse
// (slope/1.5, capped at 1).
export function paymentSubscore(loan: Loan): number {
  const trend = loan.paymentTrendDaysLate;
  if (!trend.length) return 0;
  const avg = trend.reduce((a, b) => a + b, 0) / trend.length;
  const max = Math.max(...trend);
  const slope = paymentTrendSlope(loan);
  const score =
    Math.min(avg / 8, 1) * 25 +
    Math.min(max / 15, 1) * 5 +
    (slope > 0 ? Math.min(slope / 1.5, 1) * 5 : 0);
  return Math.min(score, 35);
}

// DSCR (max 25): breach is worst (25); headroom bands below the covenant
// step down as the cushion grows. No DSCR reported scores a flat 5 —
// unmonitored covenant risk, not zero risk.
export function dscrSubscore(loan: Loan): number {
  const dscr = loan.dscr;
  if (!dscr) return 5;
  if (dscr.current < dscr.covenant) return 25;
  const headroomPct = ((dscr.current - dscr.covenant) / dscr.covenant) * 100;
  if (headroomPct < 3) return 22;
  if (headroomPct < 7) return 18;
  if (headroomPct < 12) return 12;
  if (headroomPct < 25) return 6;
  return 0;
}

// LTV (max 15): at/above the covenant is worst (15); headroom bands step
// down as collateral cover grows. No LTV reported scores 0 — unlike DSCR,
// an absent LTV is not treated as covenant risk on its own.
export function ltvSubscore(loan: Loan): number {
  const ltv = loan.ltv;
  if (!ltv) return 0;
  if (ltv.current >= ltv.covenant) return 15;
  const headroomPct = ((ltv.covenant - ltv.current) / ltv.covenant) * 100;
  if (headroomPct < 3) return 13;
  if (headroomPct < 7) return 10;
  if (headroomPct < 12) return 6;
  return 0;
}

// Docs (max 15): linear in incompleteness —
// (100 - docCompleteness%) / 100 * 15.
export function docSubscore(loan: Loan): number {
  return ((100 - docCompletenessScore(loan)) / 100) * 15;
}

// Concentration (max 10): absolute single-name exposure bands.
export function concentrationSubscore(loan: Loan): number {
  const e = loan.exposureUsd;
  if (e >= 20_000_000) return 10;
  if (e >= 10_000_000) return 7;
  if (e >= 5_000_000) return 4;
  if (e >= 2_000_000) return 2;
  return 0;
}

// Tie-break order for primaryDriver when two drivers tie on points.
const DRIVER_TIEBREAK: RiskDriver[] = [
  "Payment Drift",
  "Covenant Proximity",
  "Liquidity Stress",
  "Document Gap",
  "Concentration Risk"
];

const DOC_LABELS: Record<keyof Loan["docSignals"], string> = {
  loanAgreement: "Loan agreement",
  covenantSchedule: "Covenant schedule",
  insuranceCertificate: "Insurance certificate",
  borrowerFinancials: "Borrower financials"
};

function fmtUsd(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Score a raw loan. Returns the total score, status, primary driver, the
 * per-driver contributions (all five drivers, points rounded to 1 decimal)
 * and explanations (only drivers with points > 0, sorted desc, weights
 * summing to exactly 100).
 */
export function scoreLoan(loan: Loan): RiskAssessment {
  const avg = avgLateDays(loan);
  const slope = paymentTrendSlope(loan);
  const docScore = docCompletenessScore(loan);
  const trend = loan.paymentTrendDaysLate;
  const maxLate = trend.length ? Math.max(...trend) : 0;
  const lateCount = trend.filter((d) => d > 0).length;

  // --- Payment Drift evidence ---
  const paymentEvidence: string[] = [
    `Avg lateness ${avg.toFixed(1)} days over last ${trend.length} payment${trend.length === 1 ? "" : "s"}, trend ${slope >= 0 ? "+" : ""}${slope.toFixed(1)} days/payment`
  ];
  if (maxLate > 0) {
    paymentEvidence.push(
      `Worst payment ${maxLate} days late; ${lateCount} of ${trend.length} recent payments late`
    );
  }

  // --- Covenant Proximity (DSCR) evidence ---
  let dscrEvidence: string[];
  let dscrLabel: string;
  if (!loan.dscr) {
    dscrEvidence = ["No DSCR reported — covenant compliance unmonitored"];
    dscrLabel = "DSCR not reported";
  } else if (loan.dscr.current < loan.dscr.covenant) {
    const belowPct = ((loan.dscr.covenant - loan.dscr.current) / loan.dscr.covenant) * 100;
    dscrEvidence = [
      `DSCR ${loan.dscr.current.toFixed(2)} vs covenant ${loan.dscr.covenant.toFixed(2)} (${belowPct.toFixed(1)}% below covenant)`
    ];
    dscrLabel = "DSCR below covenant";
  } else {
    const headroomPct = ((loan.dscr.current - loan.dscr.covenant) / loan.dscr.covenant) * 100;
    dscrEvidence = [
      `DSCR ${loan.dscr.current.toFixed(2)} vs covenant ${loan.dscr.covenant.toFixed(2)} (${headroomPct.toFixed(1)}% headroom)`
    ];
    dscrLabel = "DSCR near covenant threshold";
  }

  // --- Liquidity Stress (LTV) evidence ---
  let ltvEvidence: string[];
  if (!loan.ltv) {
    ltvEvidence = ["No LTV reported"];
  } else if (loan.ltv.current >= loan.ltv.covenant) {
    ltvEvidence = [
      `LTV ${loan.ltv.current.toFixed(2)} vs covenant ${loan.ltv.covenant.toFixed(2)} (at or above covenant)`
    ];
  } else {
    const headroomPct = ((loan.ltv.covenant - loan.ltv.current) / loan.ltv.covenant) * 100;
    ltvEvidence = [
      `LTV ${loan.ltv.current.toFixed(2)} vs covenant ${loan.ltv.covenant.toFixed(2)} (${headroomPct.toFixed(1)}% headroom)`
    ];
  }

  // --- Document Gap evidence ---
  const docGaps = (Object.keys(loan.docSignals) as (keyof Loan["docSignals"])[])
    .filter((k) => loan.docSignals[k] !== "OK")
    .map((k) => `${DOC_LABELS[k]} ${loan.docSignals[k]}`);
  const docEvidence: string[] =
    docGaps.length > 0
      ? [`${docGaps.join("; ")} (doc completeness ${docScore}%)`]
      : ["All loan package documents current"];

  // --- Concentration Risk evidence ---
  const concentrationEvidence: string[] = [
    `Exposure ${fmtUsd(loan.exposureUsd)} (single-name concentration)`
  ];

  const raw: { driver: RiskDriver; label: string; points: number; maxPoints: number; evidence: string[] }[] = [
    {
      driver: "Payment Drift",
      label: "Payment delays increasing",
      points: paymentSubscore(loan),
      maxPoints: 35,
      evidence: paymentEvidence
    },
    {
      driver: "Covenant Proximity",
      label: dscrLabel,
      points: dscrSubscore(loan),
      maxPoints: 25,
      evidence: dscrEvidence
    },
    {
      driver: "Liquidity Stress",
      label: "LTV near covenant limit",
      points: ltvSubscore(loan),
      maxPoints: 15,
      evidence: ltvEvidence
    },
    {
      driver: "Document Gap",
      label: "Documentation gaps",
      points: docSubscore(loan),
      maxPoints: 15,
      evidence: docEvidence
    },
    {
      driver: "Concentration Risk",
      label: "Single-name concentration exposure",
      points: concentrationSubscore(loan),
      maxPoints: 10,
      evidence: concentrationEvidence
    }
  ];

  const score = Math.max(0, Math.min(100, Math.round(raw.reduce((a, d) => a + d.points, 0))));

  // Weights: each driver's share of the total, rounded, then the largest
  // contribution is adjusted so the weights sum to exactly 100. A zero
  // score means every weight is 0.
  const drivers: RiskDriverContribution[] = raw.map((d) => ({
    driver: d.driver,
    label: d.label,
    points: round1(d.points),
    maxPoints: d.maxPoints,
    weight: 0,
    evidence: d.evidence
  }));
  if (score > 0) {
    const totalPoints = drivers.reduce((a, d) => a + d.points, 0);
    if (totalPoints > 0) {
      drivers.forEach((d) => {
        d.weight = Math.round((d.points / totalPoints) * 100);
      });
      const weightSum = drivers.reduce((a, d) => a + d.weight, 0);
      if (weightSum !== 100) {
        // Adjust the largest-points contribution (tie-break order first).
        const largest = [...drivers].sort(
          (a, b) =>
            b.points - a.points ||
            DRIVER_TIEBREAK.indexOf(a.driver) - DRIVER_TIEBREAK.indexOf(b.driver)
        )[0];
        largest.weight += 100 - weightSum;
      }
    }
  }

  const primaryDriver = [...drivers].sort(
    (a, b) =>
      b.points - a.points ||
      DRIVER_TIEBREAK.indexOf(a.driver) - DRIVER_TIEBREAK.indexOf(b.driver)
  )[0].driver;

  const explanations: RiskExplanation[] = drivers
    .filter((d) => d.points > 0)
    .sort((a, b) => b.points - a.points)
    .map((d) => ({ label: d.label, weight: d.weight, evidence: d.evidence }));

  return {
    score,
    status: statusFromScore(score),
    primaryDriver,
    drivers,
    explanations
  };
}

/** Alias for scoreLoan. */
export const computeRisk = scoreLoan;
