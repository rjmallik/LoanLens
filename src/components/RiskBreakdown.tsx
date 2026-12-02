import Card from "./Card";
import type { RiskDriver, ScoredLoan } from "../types";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";

/** One distinct color per risk driver so slices are told apart at a glance. */
const DRIVER_COLORS: Record<RiskDriver, string> = {
  "Payment Drift": "#e11d48",
  "Covenant Proximity": "#d97706",
  "Document Gap": "#0284c7",
  "Liquidity Stress": "#7c3aed",
  "Revenue Volatility": "#059669",
  "Concentration Risk": "#475569"
};

function driverColor(driver: string): string {
  return (DRIVER_COLORS as Record<string, string>)[driver] ?? "#64748b";
}

export default function RiskBreakdown({ loans }: { loans: ScoredLoan[] }) {
  const byDriver = loans.reduce<Record<string, number>>((acc, l) => {
    if (l.status === "GREEN") return acc;
    acc[l.primaryDriver] = (acc[l.primaryDriver] || 0) + 1;
    return acc;
  }, {});

  const total = Object.values(byDriver).reduce((a, b) => a + b, 0);
  const data = Object.entries(byDriver)
    .map(([name, value]) => ({ name, value, share: total === 0 ? 0 : value / total }))
    .sort((a, b) => b.value - a.value);

  return (
    <Card
      title="At-Risk Breakdown"
      subtitle="Grouped by primary driver (non-green loans)"
      right={<span className="rounded-full border bg-slate-50 px-2.5 py-1 text-xs text-slate-600">Driver</span>}
    >
      {data.length === 0 ? (
        <p className="text-sm text-slate-600">No at-risk loans in current filter.</p>
      ) : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie dataKey="value" data={data} innerRadius={55} outerRadius={80} paddingAngle={3}>
                {data.map((entry) => (
                  <Cell key={entry.name} fill={driverColor(entry.name)} />
                ))}
              </Pie>
              <Tooltip formatter={(value: unknown, name: unknown) => [`${value} loan(s)`, name as string]} />
            </PieChart>
          </ResponsiveContainer>
          <div className="mt-3 space-y-1 text-sm">
            {data.map((d) => (
              <div key={d.name} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-700">
                  <span
                    className="inline-block h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: driverColor(d.name) }}
                  />
                  {d.name as RiskDriver}
                </span>
                <span className="font-medium">
                  {d.value} · {Math.round(d.share * 100)}%
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
