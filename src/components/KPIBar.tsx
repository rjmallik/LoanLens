import Card from "./Card";
import { formatUsd } from "../utils/format";
import { expectedLoss } from "../utils/loanMath";
import type { ScoredLoan } from "../types";

export default function KPIBar({ loans }: { loans: ScoredLoan[] }) {
  const total = loans.length;
  const atRiskLoans = loans.filter((l) => l.status !== "GREEN");
  const atRisk = atRiskLoans.length;
  const exposure = atRiskLoans.reduce((acc, l) => acc + l.exposureUsd, 0);
  const loss12mo = loans.reduce((acc, l) => acc + expectedLoss(l.exposureUsd, l.riskScore, l.ltv?.current), 0);

  return (
    <div className="grid gap-4 md:grid-cols-4">
      <Card title="Loans Monitored" className="px-0 py-0">
        <div className="text-3xl font-semibold">{total}</div>
        <p className="mt-1 text-sm text-slate-600">Active portfolio coverage</p>
      </Card>
      <Card title="At Risk" className="px-0 py-0">
        <div className="text-3xl font-semibold">{atRisk}</div>
        <p className="mt-1 text-sm text-slate-600">Needs review &amp; action</p>
      </Card>
      <Card title="Exposure at Risk" className="px-0 py-0">
        <div className="text-3xl font-semibold">{formatUsd(exposure)}</div>
        <p className="mt-1 text-sm text-slate-600">Exposure tied to risk flags</p>
      </Card>
      <Card title="Expected Loss (12-mo)" className="px-0 py-0">
        <div className="text-3xl font-semibold">{formatUsd(loss12mo)}</div>
        <p className="mt-1 text-sm text-slate-600">Probability-weighted loss, next 12 months</p>
      </Card>
    </div>
  );
}
