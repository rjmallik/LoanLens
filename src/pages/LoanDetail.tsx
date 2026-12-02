import { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Card from "../components/Card";
import Timeline from "../components/Timeline";
import ExplainabilityPanel from "../components/ExplainabilityPanel";
import RecommendedActions from "../components/RecommendedActions";
import StatusPill from "../components/StatusPill";
import EmptyState from "../components/EmptyState";
import { formatDate, formatPct, formatUsd } from "../utils/format";
import { avgLateDays, docCompletenessScore, scoreLoan } from "../utils/risk";
import { expectedLoss, lgdFromLtv, monthlyPayment, pdFromScore } from "../utils/loanMath";
import { downloadText } from "../utils/download";
import { useLoans } from "../hooks/useLoans";
import type { Loan, ScoredLoan } from "../types";

type WhatIf = { avgLate: number; dscr: number; ltv: number; docCompleteness: number };

type DocValue = "OK" | "MISSING" | "OUTDATED";

/**
 * Approximate a chosen doc-completeness percentage with OK / OUTDATED /
 * MISSING signals. Each OK doc is worth 25 points, OUTDATED 12.5, so the
 * rebuilt score lands close to the chosen value (within ~12 points when
 * the remainder falls on a doc that cannot be OUTDATED).
 */
function docSignalsForCompleteness(completeness: number): Loan["docSignals"] {
  let remaining = completeness / 25; // 0..4 points to distribute
  // Decide one doc's value from the points left. Docs that cannot be
  // OUTDATED (loanAgreement, covenantSchedule) fall through to MISSING and
  // the leftover points are offered to the next doc instead.
  const take = (allowsOutdated: boolean): DocValue => {
    if (remaining >= 1) {
      remaining -= 1;
      return "OK";
    }
    if (remaining >= 0.5 && allowsOutdated) {
      remaining -= 0.5;
      return "OUTDATED";
    }
    return "MISSING";
  };
  const loanAgreement = take(false);
  const covenantSchedule = take(false);
  const insuranceCertificate = take(true);
  const borrowerFinancials = take(true);
  return {
    // loanAgreement / covenantSchedule can only be OK or MISSING; take()
    // never returns OUTDATED for them, the ternary is a type-level guard.
    loanAgreement: loanAgreement === "OUTDATED" ? "MISSING" : loanAgreement,
    covenantSchedule: covenantSchedule === "OUTDATED" ? "MISSING" : covenantSchedule,
    insuranceCertificate,
    borrowerFinancials
  };
}

function buildAuditMarkdown(loan: ScoredLoan): string {
  const computed = scoreLoan(loan);
  const rate = loan.annualRatePct ?? 7.5;
  const term = loan.remainingTermMonths ?? 24;
  const monthly = monthlyPayment(loan.exposureUsd, rate, term);
  const loss = expectedLoss(loan.exposureUsd, loan.riskScore, loan.ltv?.current);
  const pd = pdFromScore(loan.riskScore);
  const lgd = loan.ltv ? lgdFromLtv(loan.ltv.current) : null;
  const lines: string[] = [
    `# Loan Audit Summary — ${loan.id}`,
    ``,
    `Borrower: ${loan.borrower}`,
    `Sector: ${loan.sector} • Region: ${loan.region} • Type: ${loan.type}`,
    `Exposure: ${formatUsd(loan.exposureUsd)}`,
    ``,
    `## Risk score (computed)`,
    ``,
    `- Score: ${loan.riskScore} / 100 (${loan.status})`,
    `- Primary driver: ${loan.primaryDriver}`,
    `- Scores are computed from payment, covenant, document and exposure signals — see the breakdown below.`,
    ``,
    `## Driver breakdown`,
    ``,
    `| Driver | Points | Weight | Evidence |`,
    `| --- | --- | --- | --- |`,
    ...computed.drivers.map(
      (d) => `| ${d.label} | ${d.points} / ${d.maxPoints} | ${d.weight}% | ${d.evidence.join("; ") || "—"} |`
    ),
    ``,
    `## Key metrics`,
    ``,
    `- Average days late (recent payments): ${avgLateDays(loan)}`,
    `- Document completeness: ${docCompletenessScore(loan)}%`,
    `- DSCR: ${loan.dscr ? `${loan.dscr.current.toFixed(2)} (covenant ${loan.dscr.covenant.toFixed(2)})` : "N/A"}`,
    `- LTV: ${loan.ltv ? `${loan.ltv.current.toFixed(2)} (covenant ${loan.ltv.covenant.toFixed(2)})` : "N/A"}`,
    `- Monthly payment: ${formatUsd(monthly)} (${rate}% APR, ${term} months remaining${
      loan.annualRatePct === undefined || loan.remainingTermMonths === undefined ? " — rate/term assumed" : ""
    })`,
    `- Probability of default (from score): ${formatPct(pd)}`,
    `- Loss given default (from LTV): ${lgd === null ? "N/A" : formatPct(lgd)}`,
    `- Expected loss (12-mo): ${formatUsd(loss)}`,
    `- Last payment: ${formatDate(loan.lastPaymentDate)}`,
    `- Next due: ${formatDate(loan.nextDueDate)}`,
    ``,
    `## Document signals`,
    ``,
    ...Object.entries(loan.docSignals).map(([k, v]) => `- ${k}: ${v}`),
    ``,
    `## Timeline`,
    ``,
    ...loan.timeline.map((t) => `- ${t.date}: ${t.label}${t.severity ? ` (${t.severity})` : ""}`),
    ``,
    `## Recommended actions`,
    ``,
    ...(loan.recommendedActions.length === 0
      ? ["- None."]
      : loan.recommendedActions.map((a) => `- [ ] ${a.title} — ${a.owner}, due ${formatDate(a.dueDate)}`)),
    ``,
    `Generated by LoanLens.`
  ];
  return lines.join("\n");
}

export default function LoanDetail() {
  const { id } = useParams();
  const { loans } = useLoans();
  const loan = useMemo(() => loans.find((l) => l.id === id), [loans, id]);

  const initialWhatIf: WhatIf = useMemo(
    () => ({
      avgLate: loan ? Math.round(avgLateDays(loan)) : 0,
      dscr: loan?.dscr ? loan.dscr.current : 1.2,
      ltv: loan?.ltv ? loan.ltv.current : 0.65,
      docCompleteness: loan ? docCompletenessScore(loan) : 100
    }),
    // Recompute the starting point only when a different loan is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loan?.id]
  );
  const [whatIf, setWhatIf] = useState<WhatIf>(initialWhatIf);
  useEffect(() => {
    setWhatIf(initialWhatIf);
  }, [initialWhatIf]);

  const avgLate = loan ? avgLateDays(loan) : 0;
  const docScore = loan ? docCompletenessScore(loan) : 0;

  const simulated = useMemo(() => {
    if (!loan) return null;
    const result = scoreLoan({
      ...loan,
      paymentTrendDaysLate: [whatIf.avgLate, whatIf.avgLate, whatIf.avgLate, whatIf.avgLate, whatIf.avgLate],
      dscr: loan.dscr
        ? { ...loan.dscr, current: whatIf.dscr }
        : { current: whatIf.dscr, covenant: 1.15 },
      ltv: loan.ltv ? { ...loan.ltv, current: whatIf.ltv } : { current: whatIf.ltv, covenant: 0.75 },
      docSignals: docSignalsForCompleteness(whatIf.docCompleteness)
    });
    return result;
  }, [loan, whatIf]);

  if (!loan) {
    return <EmptyState title="Loan not found" body="This loan id does not exist in the portfolio." />;
  }

  const rate = loan.annualRatePct ?? 7.5;
  const term = loan.remainingTermMonths ?? 24;
  const rateAssumed = loan.annualRatePct === undefined;
  const termAssumed = loan.remainingTermMonths === undefined;
  const monthly = monthlyPayment(loan.exposureUsd, rate, term);
  const loss = expectedLoss(loan.exposureUsd, loan.riskScore, loan.ltv?.current);
  const pd = pdFromScore(loan.riskScore);
  const lgd = loan.ltv ? lgdFromLtv(loan.ltv.current) : null;
  const delta = simulated ? simulated.score - loan.riskScore : 0;
  const trendData = loan.paymentTrendDaysLate.map((daysLate, i) => ({ payment: i + 1, daysLate }));

  const setField = <K extends keyof WhatIf>(key: K, value: number) => setWhatIf((w) => ({ ...w, [key]: value }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{loan.id}</h1>
            <StatusPill status={loan.status} />
            <span className="rounded-full border bg-slate-50 px-2.5 py-1 text-xs text-slate-600">Risk Score: {loan.riskScore}</span>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {loan.borrower} • {loan.sector} • {loan.region} • {loan.type}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Score computed from payment, covenant, document and exposure signals.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            className="rounded-2xl border bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            onClick={() => downloadText(`loan-${loan.id}-audit.md`, buildAuditMarkdown(loan), "text/markdown")}
          >
            Export Audit Summary
          </button>
          <Link
            to="/"
            className="rounded-2xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Back to Portfolio
          </Link>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Timeline items={loan.timeline} />

          <Card title="Payment lateness trend" subtitle="Days late per recent payment (most recent last)">
            {trendData.length === 0 ? (
              <p className="text-sm text-slate-600">No recent payment history for this loan.</p>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trendData} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="payment" tick={{ fontSize: 12 }} label={{ value: "Payment #", position: "insideBottom", offset: -4, fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} label={{ value: "Days late", angle: -90, position: "insideLeft", fontSize: 12 }} />
                    <Tooltip formatter={(v: unknown) => [`${v} day(s) late`, "Days late"]} labelFormatter={(n) => `Payment #${n}`} />
                    <Line type="monotone" dataKey="daysLate" stroke="#e11d48" strokeWidth={2} dot={{ r: 3 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <Card title="Key metrics" subtitle="Operational signals used for monitoring and intervention">
            <div className="grid gap-3 md:grid-cols-2">
              <Metric label="Exposure" value={formatUsd(loan.exposureUsd)} hint="Portfolio risk & capital impact" />
              <Metric label="Primary Driver" value={loan.primaryDriver} hint="Fast routing to the right workflow" />
              <Metric label="Avg days late (recent)" value={`${avgLate}`} hint="Payment drift early warning" />
              <Metric label="Doc completeness" value={`${docScore}%`} hint="Reduce manual document review" />
              <Metric label="Last payment" value={formatDate(loan.lastPaymentDate)} hint="Servicing freshness" />
              <Metric label="Next due" value={formatDate(loan.nextDueDate)} hint="Upcoming obligation window" />
              <Metric
                label="DSCR"
                value={loan.dscr ? `${loan.dscr.current.toFixed(2)} (covenant ${loan.dscr.covenant.toFixed(2)})` : "N/A"}
                hint="Covenant proximity indicator"
              />
              <Metric
                label="LTV"
                value={loan.ltv ? `${loan.ltv.current.toFixed(2)} (covenant ${loan.ltv.covenant.toFixed(2)})` : "N/A"}
                hint="Leverage & collateral coverage"
              />
              <Metric
                label="Monthly payment"
                value={formatUsd(monthly)}
                hint={`${rate}% APR, ${term} mo remaining${rateAssumed || termAssumed ? " (assumed — not on file)" : ""}`}
              />
              <Metric label="Expected loss (12-mo)" value={formatUsd(loss)} hint="Probability-weighted loss" />
              <Metric label="Probability of default" value={formatPct(pd)} hint="Derived from the risk score" />
              <Metric label="Loss given default" value={lgd === null ? "N/A" : formatPct(lgd)} hint="Derived from LTV" />
            </div>

            <div className="mt-4 rounded-xl border bg-slate-50 p-3 text-xs text-slate-600">
              Commercial note: metrics are presented alongside “why it matters” so non-technical users can take action quickly.
            </div>
          </Card>

          <Card title="Document signals" subtitle="Loan package completeness (supports transparency & audit readiness)">
            <div className="grid gap-2 md:grid-cols-2">
              <Signal label="Loan Agreement" value={loan.docSignals.loanAgreement} />
              <Signal label="Covenant Schedule" value={loan.docSignals.covenantSchedule} />
              <Signal label="Insurance Certificate" value={loan.docSignals.insuranceCertificate} />
              <Signal label="Borrower Financials" value={loan.docSignals.borrowerFinancials} />
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <ExplainabilityPanel explanations={loan.explanations} />

          <Card title="What-if simulator" subtitle="Change a signal and see the recomputed score live">
            <div className="space-y-4">
              <WhatIfControl
                label="Avg days late"
                value={whatIf.avgLate}
                min={0}
                max={15}
                step={1}
                display={`${whatIf.avgLate} day(s)`}
                onChange={(v) => setField("avgLate", v)}
              />
              <WhatIfControl
                label="DSCR (current)"
                value={whatIf.dscr}
                min={0.9}
                max={1.6}
                step={0.01}
                display={whatIf.dscr.toFixed(2)}
                onChange={(v) => setField("dscr", v)}
              />
              <WhatIfControl
                label="LTV (current)"
                value={whatIf.ltv}
                min={0.4}
                max={0.9}
                step={0.01}
                display={whatIf.ltv.toFixed(2)}
                onChange={(v) => setField("ltv", v)}
              />
              <WhatIfControl
                label="Doc completeness"
                value={whatIf.docCompleteness}
                min={0}
                max={100}
                step={5}
                display={`${whatIf.docCompleteness}%`}
                onChange={(v) => setField("docCompleteness", v)}
              />
            </div>

            {simulated && (
              <div className="mt-4 rounded-xl border bg-slate-50 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">Simulated score: {simulated.score}</span>
                  <StatusPill status={simulated.status} />
                  <span
                    className={`text-sm font-semibold ${
                      delta > 0 ? "text-rose-600" : delta < 0 ? "text-emerald-600" : "text-slate-600"
                    }`}
                  >
                    {delta > 0 ? `+${delta}` : `${delta}`}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-600">
                  vs current {loan.riskScore} ({loan.status}) · driver: {simulated.primaryDriver}
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setWhatIf(initialWhatIf)}
              className="mt-4 rounded-xl border bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Reset
            </button>
          </Card>

          <RecommendedActions loanId={loan.id} actions={loan.recommendedActions} />
        </div>
      </div>
    </div>
  );
}

function WhatIfControl({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
        <label htmlFor={`whatif-${label}`}>{label}</label>
        <span className="text-slate-900">{display}</span>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <input
          id={`whatif-${label}`}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="flex-1"
        />
        <input
          type="number"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v)));
          }}
          className="w-20 rounded-lg border px-2 py-1 text-xs outline-none"
        />
      </div>
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="rounded-2xl border bg-white p-4">
      <div className="text-xs font-semibold text-slate-600">{label}</div>
      <div className="mt-1 text-sm font-semibold text-slate-900">{value}</div>
      <div className="mt-1 text-xs text-slate-500">{hint}</div>
    </div>
  );
}

function Signal({ label, value }: { label: string; value: string }) {
  const badge =
    value === "OK"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : value === "OUTDATED"
        ? "bg-amber-50 text-amber-700 border-amber-200"
        : "bg-rose-50 text-rose-700 border-rose-200";

  const label2 = value === "OK" ? "OK" : value === "OUTDATED" ? "Outdated" : "Missing";

  return (
    <div className="flex items-center justify-between rounded-2xl border p-4">
      <div>
        <div className="text-sm font-semibold">{label}</div>
        <div className="text-xs text-slate-500">Package signal</div>
      </div>
      <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${badge}`}>{label2}</span>
    </div>
  );
}
