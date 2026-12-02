import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { ScoredLoan } from "../types";
import StatusPill from "./StatusPill";
import { formatUsd, formatDate } from "../utils/format";

type SortKey = "borrower" | "riskScore" | "exposureUsd" | "nextDueDate";
type SortDir = "asc" | "desc";

const SORTABLE: { key: SortKey; label: string }[] = [
  { key: "borrower", label: "Borrower" },
  { key: "riskScore", label: "Risk Score" },
  { key: "exposureUsd", label: "Exposure" },
  { key: "nextDueDate", label: "Next Due" }
];

function compareLoans(a: ScoredLoan, b: ScoredLoan, key: SortKey): number {
  switch (key) {
    case "borrower":
      return a.borrower.localeCompare(b.borrower);
    case "riskScore":
      return a.riskScore - b.riskScore;
    case "exposureUsd":
      return a.exposureUsd - b.exposureUsd;
    case "nextDueDate":
      return new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime();
  }
}

export default function LoanTable({ loans }: { loans: ScoredLoan[] }) {
  const [sortKey, setSortKey] = useState<SortKey>("riskScore");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const sorted = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return loans.slice().sort((a, b) => compareLoans(a, b, sortKey) * dir);
  }, [loans, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      // Numbers and dates read best high-to-low first; names A-to-Z.
      setSortDir(key === "borrower" ? "asc" : "desc");
    }
  };

  const headerCell = (key: SortKey, label: string) => {
    const active = sortKey === key;
    return (
      <th
        key={key}
        className="py-3 pr-4"
        aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-900"
        >
          {label}
          <span aria-hidden="true" className={active ? "text-slate-900" : "text-slate-300"}>
            {active ? (sortDir === "asc" ? "▲" : "▼") : "△"}
          </span>
        </button>
      </th>
    );
  };

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="text-xs uppercase text-slate-500">
          <tr>
            <th className="py-3 pr-4">Loan</th>
            {headerCell("borrower", "Borrower")}
            <th className="py-3 pr-4">Status</th>
            {headerCell("riskScore", "Risk Score")}
            <th className="py-3 pr-4">Primary Driver</th>
            {headerCell("exposureUsd", "Exposure")}
            {headerCell("nextDueDate", "Next Due")}
            <th className="py-3">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {sorted.map((l) => (
            <tr key={l.id} className="hover:bg-slate-50">
              <td className="py-3 pr-4 font-medium">{l.id}</td>
              <td className="py-3 pr-4">{l.borrower}</td>
              <td className="py-3 pr-4">
                <StatusPill status={l.status} />
              </td>
              <td className="py-3 pr-4">{l.riskScore}</td>
              <td className="py-3 pr-4">{l.primaryDriver}</td>
              <td className="py-3 pr-4">{formatUsd(l.exposureUsd)}</td>
              <td className="py-3 pr-4">{formatDate(l.nextDueDate)}</td>
              <td className="py-3">
                <Link
                  to={`/loans/${encodeURIComponent(l.id)}`}
                  className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Review
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
