import type { Alert, AlertSeverity, RiskDriver, ScoredLoan } from "../types";
import { docCompletenessScore, scoreLoan } from "./risk";

// ---------------------------------------------------------------------------
// Alert derivation: every alert is produced by a deterministic rule applied
// to a scored loan's driver contributions — never by loan id, and never
// from a hardcoded list. Change a loan's raw signals and its alerts
// change with it.
// ---------------------------------------------------------------------------

type Assignee = Alert["assignee"];

type RuleHit = {
  slug: string;
  severity: AlertSeverity;
  driver: RiskDriver;
  title: string;
  whyItMatters: string;
  evidence: string;
  assignee: Assignee;
};

const SEVERITY_RANK: Record<AlertSeverity, number> = { HIGH: 0, MED: 1, LOW: 2 };
const DUE_DAYS: Record<AlertSeverity, number> = { HIGH: 10, MED: 15, LOW: 30 };

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDate(d);
}

function fmtUsd(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

/** Alert date: the latest WARN/RISK timeline event, else last payment. */
function alertCreatedAt(loan: ScoredLoan): string {
  const flagged = loan.timeline
    .filter((t) => t.severity === "WARN" || t.severity === "RISK")
    .map((t) => t.date)
    .sort();
  return flagged.length ? flagged[flagged.length - 1] : loan.lastPaymentDate;
}

function ruleHitsFor(loan: ScoredLoan): RuleHit[] {
  const assessment = scoreLoan(loan);
  const points = new Map<RiskDriver, number>(
    assessment.drivers.map((d) => [d.driver, d.points])
  );
  const paymentPts = points.get("Payment Drift") ?? 0;
  const concentrationPts = points.get("Concentration Risk") ?? 0;

  const docScore = docCompletenessScore(loan);
  const trend = loan.paymentTrendDaysLate;
  const avgLate =
    trend.length > 0 ? trend.reduce((a, b) => a + b, 0) / trend.length : 0;
  const maxLate = trend.length ? Math.max(...trend) : 0;

  const hits: RuleHit[] = [];

  // Payment drift: sustained lateness (20+ of 35 payment points).
  if (paymentPts >= 20) {
    hits.push({
      slug: "payment-drift",
      severity: "HIGH",
      driver: "Payment Drift",
      title: "Payment delay trend detected",
      whyItMatters:
        "Escalating lateness increases delinquency probability and servicing burden.",
      evidence: `Last ${trend.length} payments average ${avgLate.toFixed(1)} days late (worst ${maxLate} days); payment subscore ${paymentPts.toFixed(1)}/35.`,
      assignee: "Loan Officer"
    });
  }

  // DSCR: breach is HIGH; tight-but-passing headroom (<5%) is MED.
  if (loan.dscr) {
    const { current, covenant } = loan.dscr;
    if (current < covenant) {
      const belowPct = ((covenant - current) / covenant) * 100;
      hits.push({
        slug: "dscr-breach",
        severity: "HIGH",
        driver: "Covenant Proximity",
        title: "DSCR below covenant (potential breach)",
        whyItMatters:
          "Potential covenant breach requires immediate review and action plan.",
        evidence: `DSCR ${current.toFixed(2)} vs covenant ${covenant.toFixed(2)} (${belowPct.toFixed(1)}% below covenant).`,
        assignee: "Credit Risk"
      });
    } else {
      const headroomPct = ((current - covenant) / covenant) * 100;
      if (headroomPct < 5) {
        hits.push({
          slug: "dscr-proximity",
          severity: "MED",
          driver: "Covenant Proximity",
          title: "DSCR nearing covenant threshold",
          whyItMatters:
            "Tight covenant margin can trigger technical default and remediation processes.",
          evidence: `DSCR ${current.toFixed(2)} vs covenant ${covenant.toFixed(2)} (${headroomPct.toFixed(1)}% headroom).`,
          assignee: "Credit Risk"
        });
      }
    }
  }

  // LTV: at/above covenant, or headroom under 2%, is MED.
  if (loan.ltv) {
    const { current, covenant } = loan.ltv;
    const headroomPct = ((covenant - current) / covenant) * 100;
    if (current >= covenant || headroomPct < 2) {
      hits.push({
        slug: "ltv-proximity",
        severity: "MED",
        driver: "Liquidity Stress",
        title: "LTV near covenant limit",
        whyItMatters:
          "Thin collateral cover leaves little room for value decline before the covenant binds.",
        evidence:
          current >= covenant
            ? `LTV ${current.toFixed(2)} vs covenant ${covenant.toFixed(2)} (at or above covenant).`
            : `LTV ${current.toFixed(2)} vs covenant ${covenant.toFixed(2)} (${headroomPct.toFixed(1)}% headroom).`,
        assignee: "Credit Risk"
      });
    }
  }

  // Documentation: <50% completeness is HIGH, 50–75% (inclusive) is MED.
  if (docScore < 50) {
    const missing = (Object.keys(loan.docSignals) as (keyof ScoredLoan["docSignals"])[])
      .filter((k) => loan.docSignals[k] !== "OK")
      .map((k) => `${k} ${loan.docSignals[k]}`);
    hits.push({
      slug: "docs-missing",
      severity: "HIGH",
      driver: "Document Gap",
      title: "Borrower reporting package missing",
      whyItMatters:
        "Missing reporting blocks risk assessment and increases compliance exposure.",
      evidence: `Doc completeness ${docScore}% — ${missing.join("; ")}.`,
      assignee: "Compliance"
    });
  } else if (docScore <= 75) {
    hits.push({
      slug: "docs-gap",
      severity: "MED",
      driver: "Document Gap",
      title: "Documentation gaps require follow-up",
      whyItMatters:
        "Incomplete or outdated documents increase operational and compliance risk.",
      evidence: `Doc completeness ${docScore}% — follow up on the outstanding loan package items.`,
      assignee: "Compliance"
    });
  }

  // Concentration: 7+ of 10 concentration points (exposure >= $10M).
  if (concentrationPts >= 7) {
    hits.push({
      slug: "concentration",
      severity: "LOW",
      driver: "Concentration Risk",
      title: "Single-name concentration exposure",
      whyItMatters:
        "A large single-name exposure amplifies portfolio impact if this borrower deteriorates.",
      evidence: `Exposure ${fmtUsd(loan.exposureUsd)} (concentration subscore ${concentrationPts.toFixed(1)}/10).`,
      assignee: "Credit Risk"
    });
  }

  // Fallback: a RED loan (score >= 75) with no HIGH alert yet still needs
  // an urgent review — its risk is spread across drivers, not one trigger.
  if (loan.riskScore >= 75 && !hits.some((h) => h.severity === "HIGH")) {
    hits.push({
      slug: "elevated-risk",
      severity: "HIGH",
      driver: loan.primaryDriver,
      title: "Elevated default risk — review required",
      whyItMatters:
        "Combined risk signals put this loan in the at-risk band without a single triggering event.",
      evidence: `Risk score ${loan.riskScore} (primary driver: ${loan.primaryDriver}).`,
      assignee: "Credit Risk"
    });
  }

  return hits;
}

/**
 * Derive the alert set for a scored portfolio. Deterministic: same
 * inputs always produce the same alerts, with stable ids
 * `AL-<loanId>-<ruleSlug>`. Sorted by severity, then newest first.
 * All derived alerts are OPEN — resolution is UI state, not data.
 */
export function deriveAlerts(loans: ScoredLoan[]): Alert[] {
  const alerts: Alert[] = [];
  for (const loan of loans) {
    const createdAt = alertCreatedAt(loan);
    for (const hit of ruleHitsFor(loan)) {
      alerts.push({
        id: `AL-${loan.id}-${hit.slug}`,
        loanId: loan.id,
        severity: hit.severity,
        status: "OPEN",
        driver: hit.driver,
        title: hit.title,
        whyItMatters: hit.whyItMatters,
        evidence: hit.evidence,
        createdAt,
        dueBy: addDays(createdAt, DUE_DAYS[hit.severity]),
        assignee: hit.assignee
      });
    }
  }
  return alerts.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}
