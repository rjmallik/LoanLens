import { useCallback, useMemo, useState } from "react";
import { LOANS } from "../data/loans";
import { scoreLoan } from "../utils/risk";
import type { Loan, ScoredLoan } from "../types";

export const CUSTOM_LOANS_KEY = "loanlens.customLoans.v1";

function loadCustomLoans(): Loan[] {
  try {
    const raw = localStorage.getItem(CUSTOM_LOANS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (l): l is Loan =>
        typeof l === "object" && l !== null && typeof (l as Loan).id === "string" && typeof (l as Loan).borrower === "string"
    );
  } catch {
    return [];
  }
}

/** Score a raw (e.g. CSV-imported) loan and fill in its computed fields. */
export function scoreImportedLoan(loan: Loan): ScoredLoan {
  const result = scoreLoan(loan);
  return {
    ...loan,
    riskScore: result.score,
    status: result.status,
    primaryDriver: result.primaryDriver,
    explanations: result.explanations
  };
}

/**
 * The merged loan list: the built-in portfolio plus any loans the user
 * imported via CSV (persisted in localStorage). Every component that reads
 * loans should use this hook so custom loans show up in the table, KPIs,
 * filters and detail pages.
 */
export function useLoans() {
  const [customRaw, setCustomRaw] = useState<Loan[]>(loadCustomLoans);

  const customLoans = useMemo(() => customRaw.map(scoreImportedLoan), [customRaw]);

  const loans = useMemo<ScoredLoan[]>(() => [...LOANS, ...customLoans], [customLoans]);

  const addCustomLoans = useCallback((rows: Loan[]) => {
    setCustomRaw((prev) => {
      const next = [...prev, ...rows];
      try {
        localStorage.setItem(CUSTOM_LOANS_KEY, JSON.stringify(next));
      } catch {
        // Storage full / unavailable: keep the in-memory list.
      }
      return next;
    });
  }, []);

  return { loans, customLoans, addCustomLoans };
}
