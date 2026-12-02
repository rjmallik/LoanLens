import { useEffect, useMemo, useState } from "react";
import type { AlertSeverity, AlertStatus } from "../types";
import AlertList from "../components/AlertList";
import Card from "../components/Card";
import { deriveAlerts } from "../utils/alerts";
import { useLoans } from "../hooks/useLoans";
import { Select } from "../components/Filters";
import EmptyState from "../components/EmptyState";

export const RESOLVED_ALERTS_KEY = "loanlens.resolvedAlerts.v1";

type AlertOverrides = { resolved: string[]; reopened: string[] };

function loadOverrides(): AlertOverrides {
  try {
    const raw = localStorage.getItem(RESOLVED_ALERTS_KEY);
    if (!raw) return { resolved: [], reopened: [] };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return { resolved: [], reopened: [] };
    const p = parsed as Partial<AlertOverrides>;
    return {
      resolved: Array.isArray(p.resolved) ? p.resolved.filter((x): x is string => typeof x === "string") : [],
      reopened: Array.isArray(p.reopened) ? p.reopened.filter((x): x is string => typeof x === "string") : []
    };
  } catch {
    return { resolved: [], reopened: [] };
  }
}

export default function Alerts() {
  const [status, setStatus] = useState<AlertStatus>("OPEN");
  const [severity, setSeverity] = useState<"ALL" | AlertSeverity>("ALL");
  const [assignee, setAssignee] = useState<"ALL" | "Loan Officer" | "Credit Risk" | "Compliance">("ALL");
  const [overrides, setOverrides] = useState<AlertOverrides>(loadOverrides);

  // Alerts are derived from the merged portfolio (built-in + CSV-imported),
  // so imported loans generate alerts too. With no custom loans this is
  // identical to the static ALERTS list.
  const { loans } = useLoans();
  const baseAlerts = useMemo(() => deriveAlerts(loans), [loans]);

  useEffect(() => {
    try {
      localStorage.setItem(RESOLVED_ALERTS_KEY, JSON.stringify(overrides));
    } catch {
      // Storage unavailable: keep the in-memory state.
    }
  }, [overrides]);

  const merged = useMemo(() => {
    return baseAlerts.map((a) => ({
      ...a,
      status: overrides.reopened.includes(a.id)
        ? ("OPEN" as AlertStatus)
        : overrides.resolved.includes(a.id) || a.status === "RESOLVED"
          ? ("RESOLVED" as AlertStatus)
          : a.status
    }));
  }, [overrides, baseAlerts]);

  const filtered = useMemo(() => {
    return merged
      .filter((a) => a.status === status)
      .filter((a) => (severity === "ALL" ? true : a.severity === severity))
      .filter((a) => (assignee === "ALL" ? true : a.assignee === assignee))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [merged, status, severity, assignee]);

  const resolve = (id: string) =>
    setOverrides((o) => ({
      resolved: o.resolved.includes(id) ? o.resolved : [...o.resolved, id],
      reopened: o.reopened.filter((x) => x !== id)
    }));

  const reopen = (id: string) =>
    setOverrides((o) => ({
      resolved: o.resolved.filter((x) => x !== id),
      reopened: o.reopened.includes(id) ? o.reopened : [...o.reopened, id]
    }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Alerts</h1>
        <p className="mt-1 text-sm text-slate-600">
          Triage early warnings, review evidence, and route interventions to keep loans on track.
        </p>
      </div>

      <Card title="Filters" subtitle="Focus on what matters for today’s workflow">
        <div className="flex flex-wrap items-center gap-2">
          <Select label="Status" value={status} options={["OPEN", "RESOLVED"]} onChange={(v) => setStatus(v as AlertStatus)} />
          <Select label="Severity" value={severity} options={["ALL", "HIGH", "MED", "LOW"]} onChange={(v) => setSeverity(v as any)} />
          <Select
            label="Assignee"
            value={assignee}
            options={["ALL", "Loan Officer", "Credit Risk", "Compliance"]}
            onChange={(v) => setAssignee(v as any)}
          />
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState title="No alerts match these filters" body="Try changing status, severity, or assignee to see more alerts." />
      ) : (
        <AlertList alerts={filtered} onResolve={resolve} onReopen={reopen} />
      )}
    </div>
  );
}
