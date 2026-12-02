import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import Card from "../components/Card";
import KPIBar from "../components/KPIBar";
import LoanTable from "../components/LoanTable";
import RiskBreakdown from "../components/RiskBreakdown";
import Highlights, { matchesSignal, SIGNAL_LABELS, type SignalFilter } from "../components/Highlights";
import { StatusChips, Select } from "../components/Filters";
import type { LoanStatus, RiskDriver } from "../types";
import { useLoans } from "../hooks/useLoans";
import { CSV_TEMPLATE, parseLoansCsv } from "../utils/csv";
import { downloadText } from "../utils/download";

const SIGNAL_VALUES: SignalFilter[] = ["payment-drift", "covenant", "docs"];

function isSignalFilter(v: string | null): v is SignalFilter {
  return v !== null && (SIGNAL_VALUES as string[]).includes(v);
}

type ImportNotice = { added: number; errors: string[] } | null;

export default function Dashboard() {
  const { loans, addCustomLoans } = useLoans();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = (searchParams.get("q") ?? "").trim();
  const signal = isSignalFilter(searchParams.get("signal")) ? (searchParams.get("signal") as SignalFilter) : null;

  const [status, setStatus] = useState<"ALL" | LoanStatus>("ALL");
  const [type, setType] = useState<"ALL" | "SMB" | "CRE" | "Syndicated">("ALL");
  const [region, setRegion] = useState<string>("ALL");
  const [driver, setDriver] = useState<"ALL" | RiskDriver>("ALL");
  const [importNotice, setImportNotice] = useState<ImportNotice>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const regions = useMemo(() => ["ALL", ...Array.from(new Set(loans.map((l) => l.region)))], [loans]);
  const drivers = useMemo(() => Array.from(new Set(loans.map((l) => l.primaryDriver))) as RiskDriver[], [loans]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return loans
      .filter((l) => {
        if (status !== "ALL" && l.status !== status) return false;
        if (type !== "ALL" && l.type !== type) return false;
        if (region !== "ALL" && l.region !== region) return false;
        if (driver !== "ALL" && l.primaryDriver !== driver) return false;
        if (signal && !matchesSignal(l, signal)) return false;
        if (q) {
          const hay = `${l.id} ${l.borrower} ${l.sector} ${l.region} ${l.type}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => b.riskScore - a.riskScore);
  }, [loans, status, type, region, driver, signal, query]);

  const clearSearch = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("q");
      return next;
    });
  };

  const clearSignal = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("signal");
      return next;
    });
  };

  const handleCsvFile = async (file: File) => {
    const text = await file.text();
    const { loans: parsed, errors } = parseLoansCsv(text);
    const existingIds = new Set(loans.map((l) => l.id));
    const fresh: typeof parsed = [];
    const allErrors = [...errors];
    for (const row of parsed) {
      if (existingIds.has(row.id)) {
        allErrors.push(`"${row.id}": a loan with this id already exists; row skipped.`);
      } else {
        fresh.push(row);
        existingIds.add(row.id);
      }
    }
    if (fresh.length > 0) addCustomLoans(fresh);
    setImportNotice({ added: fresh.length, errors: allErrors });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Portfolio Overview</h1>
          <p className="mt-1 text-sm text-slate-600">
            Monitor loan health, surface early warnings, and document evidence for clear decisioning.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadText("loanlens-template.csv", CSV_TEMPLATE, "text/csv")}
            className="rounded-2xl border bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Download CSV template
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            aria-label="Upload loans CSV"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleCsvFile(file);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="rounded-2xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Upload Loans (CSV)
          </button>
        </div>
      </div>

      {importNotice && (
        <div
          className={`rounded-2xl border p-4 text-sm ${
            importNotice.errors.length > 0 && importNotice.added === 0
              ? "border-rose-200 bg-rose-50 text-rose-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
          role="status"
        >
          <div className="flex items-start justify-between gap-4">
            <p className="font-semibold">
              {importNotice.added > 0
                ? `${importNotice.added} loan(s) imported and scored.`
                : "No loans imported."}
            </p>
            <button type="button" onClick={() => setImportNotice(null)} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
          {importNotice.errors.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
              {importNotice.errors.map((err, i) => (
                <li key={i}>{err}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {(query || signal) && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {query && (
            <span className="rounded-full border bg-white px-3 py-1.5 text-slate-700">
              {filtered.length} result{filtered.length === 1 ? "" : "s"} for &lsquo;{query}&rsquo;
              <button type="button" onClick={clearSearch} className="ml-2 font-semibold text-slate-900 underline">
                Clear
              </button>
            </span>
          )}
          {signal && (
            <span className="rounded-full border bg-white px-3 py-1.5 text-slate-700">
              Filter: {SIGNAL_LABELS[signal]}
              <button type="button" onClick={clearSignal} className="ml-2 font-semibold text-slate-900 underline">
                Clear
              </button>
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <StatusChips value={status} onChange={setStatus} />
        <div className="flex flex-wrap gap-2">
          <Select label="Type" value={type} options={["ALL", "SMB", "CRE", "Syndicated"]} onChange={(v) => setType(v as any)} />
          <Select label="Region" value={region} options={regions} onChange={(v) => setRegion(v)} />
          <Select
            label="Driver"
            value={driver === "ALL" ? "ALL" : driver}
            options={["ALL", ...drivers]}
            onChange={(v) => setDriver(v === "ALL" ? "ALL" : (v as any))}
          />
        </div>
      </div>

      <KPIBar loans={filtered} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card title="Loans" subtitle="Sortable table view for rapid triage">
            <LoanTable loans={filtered} />
          </Card>
        </div>
        <RiskBreakdown loans={filtered} />
      </div>

      <Highlights loans={filtered} />
    </div>
  );
}
