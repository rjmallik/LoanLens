import { Link } from "react-router-dom";
import Card from "./Card";
import type { Loan, ScoredLoan } from "../types";
import { avgLateDays, docCompletenessScore } from "../utils/risk";

export type SignalFilter = "payment-drift" | "covenant" | "docs";

export function matchesSignal(loan: Loan, signal: SignalFilter): boolean {
  switch (signal) {
    case "payment-drift":
      return avgLateDays(loan) >= 5;
    case "covenant":
      return !!loan.dscr && loan.dscr.current - loan.dscr.covenant <= 0.05;
    case "docs":
      return docCompletenessScore(loan) < 75;
  }
}

export const SIGNAL_LABELS: Record<SignalFilter, string> = {
  "payment-drift": "Payment drift",
  covenant: "Covenant proximity",
  docs: "Document gaps"
};

export default function Highlights({ loans }: { loans: ScoredLoan[] }) {
  // True counts across the whole current view (no cap).
  const paymentDrift = loans.filter((l) => matchesSignal(l, "payment-drift"));
  const covenantTight = loans.filter((l) => matchesSignal(l, "covenant"));
  const docGaps = loans.filter((l) => matchesSignal(l, "docs"));
  const interventions = loans.reduce((acc, l) => acc + l.recommendedActions.length, 0);

  const cards: { title: string; body: string; signal: SignalFilter }[] = [
    {
      title: "Payment drift detected",
      body:
        paymentDrift.length === 0
          ? "No significant payment drift in current view."
          : `${paymentDrift.length} loan(s) show increasing lateness (avg ≥ 5 days).`,
      signal: "payment-drift"
    },
    {
      title: "Covenant proximity (DSCR)",
      body:
        covenantTight.length === 0
          ? "No loans within 0.05 DSCR of covenant."
          : `${covenantTight.length} loan(s) are within 0.05 of DSCR covenant threshold.`,
      signal: "covenant"
    },
    {
      title: "Document gaps",
      body:
        docGaps.length === 0
          ? "No major documentation gaps detected."
          : `${docGaps.length} loan(s) have incomplete/outdated docs.`,
      signal: "docs"
    }
  ];

  return (
    <div className="space-y-3">
      <div className="grid gap-4 md:grid-cols-3">
        {cards.map((c) => (
          <Card key={c.title} title={c.title}>
            <p className="text-sm text-slate-700">{c.body}</p>
            <p className="mt-2 text-xs text-slate-500">Business value: reduces manual review and speeds intervention.</p>
            <Link
              to={`/?signal=${c.signal}`}
              className="mt-3 inline-block rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              View matching loans →
            </Link>
          </Card>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        {interventions} recommended intervention(s) across the loans in the current view.
      </p>
    </div>
  );
}
