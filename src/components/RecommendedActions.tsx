import Card from "./Card";
import { formatDate } from "../utils/format";
import { useMemo, useState } from "react";

type Action = { id: string; title: string; owner: "Loan Officer" | "Credit Risk" | "Compliance"; dueDate: string };

export const DONE_ACTIONS_KEY = "loanlens.doneActions.v1";

function loadDone(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(DONE_ACTIONS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export default function RecommendedActions({ loanId, actions }: { loanId: string; actions: Action[] }) {
  const [done, setDone] = useState<Record<string, boolean>>(loadDone);

  const ordered = useMemo(
    () => actions.slice().sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime()),
    [actions]
  );

  const toggle = (actionId: string, checked: boolean) => {
    const key = `${loanId}:${actionId}`;
    setDone((d) => {
      const next = { ...d, [key]: checked };
      try {
        localStorage.setItem(DONE_ACTIONS_KEY, JSON.stringify(next));
      } catch {
        // Storage unavailable: keep the in-memory state.
      }
      return next;
    });
  };

  return (
    <Card title="Recommended actions" subtitle="Operational next steps to keep the loan on track">
      <div className="space-y-2">
        {ordered.map((a) => (
          <label key={a.id} className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 hover:bg-slate-50">
            <input
              type="checkbox"
              checked={!!done[`${loanId}:${a.id}`]}
              onChange={(e) => toggle(a.id, e.target.checked)}
              className="mt-1"
            />
            <div className="flex-1">
              <div className="text-sm font-semibold text-slate-900">{a.title}</div>
              <div className="mt-1 flex flex-wrap gap-2 text-xs text-slate-600">
                <span className="rounded-full bg-slate-100 px-2 py-1">Owner: {a.owner}</span>
                <span className="rounded-full bg-slate-100 px-2 py-1">Due: {formatDate(a.dueDate)}</span>
              </div>
            </div>
          </label>
        ))}
      </div>

      <div className="mt-4 text-xs text-slate-500">
        Checked-off actions are saved on this device, so progress survives a reload.
      </div>
    </Card>
  );
}
