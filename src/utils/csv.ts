import type { Loan } from "../types";

/**
 * CSV import for dashboard loans.
 *
 * Columns:
 * id,borrower,sector,region,type,exposureUsd,annualRatePct,remainingTermMonths,
 * dscrCurrent,dscrCovenant,ltvCurrent,ltvCovenant,lastPaymentDate,nextDueDate,
 * paymentTrendDaysLate (semicolon-separated ints)
 *
 * Rows are validated one by one. Invalid rows are skipped and reported in
 * `errors` (with 1-based data-row numbers); valid rows are returned as raw
 * Loans — callers must run them through `scoreLoan` (see useLoans) before
 * displaying. Document signals default to OK for imported rows because the
 * CSV carries no document columns.
 */

export const CSV_COLUMNS = [
  "id",
  "borrower",
  "sector",
  "region",
  "type",
  "exposureUsd",
  "annualRatePct",
  "remainingTermMonths",
  "dscrCurrent",
  "dscrCovenant",
  "ltvCurrent",
  "ltvCovenant",
  "lastPaymentDate",
  "nextDueDate",
  "paymentTrendDaysLate"
] as const;

export const CSV_TEMPLATE = [
  CSV_COLUMNS.join(","),
  "LN-2001,Harbor Bakery LLC,Retail,West,SMB,850000,7.5,24,1.32,1.15,0.61,0.75,2025-12-28,2026-01-28,0;0;1;0;2",
  "LN-2002,Summit Storage Partners,Commercial Real Estate,Southwest,CRE,9400000,6.8,36,1.21,1.20,0.72,0.78,2025-12-30,2026-01-30,0;0;0;1;0"
].join("\n");

export type CsvParseResult = {
  loans: Loan[];
  errors: string[];
};

/** Minimal CSV line parser: handles quoted fields and escaped quotes. */
function parseLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function isValidDate(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(s).getTime());
}

function num(value: string | undefined): number | null {
  if (value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function int(value: string | undefined): number | null {
  const n = num(value);
  return n !== null && Number.isInteger(n) ? n : null;
}

export function parseLoansCsv(text: string): CsvParseResult {
  const loans: Loan[] = [];
  const errors: string[] = [];
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return { loans, errors: ["File is empty."] };
  }

  const header = parseLine(lines[0]);
  const missing = CSV_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length > 0) {
    return { loans, errors: [`Missing columns: ${missing.join(", ")}`] };
  }
  const idx = (col: string) => header.indexOf(col);
  const seenIds = new Set<string>();

  for (let r = 1; r < lines.length; r++) {
    const rowNo = r + 1; // 1-based line number in the file (header is line 1)
    const cells = parseLine(lines[r]);
    const get = (col: string) => cells[idx(col)] ?? "";
    const fail = (msg: string) => errors.push(`Row ${rowNo}: ${msg}`);

    const id = get("id");
    const borrower = get("borrower");
    const sector = get("sector");
    const region = get("region");
    const type = get("type");
    if (!id) {
      fail("missing id; row skipped.");
      continue;
    }
    if (seenIds.has(id)) {
      fail(`duplicate id "${id}" in file; row skipped.`);
      continue;
    }
    seenIds.add(id);
    if (!borrower) {
      fail(`"${id}": missing borrower; row skipped.`);
      continue;
    }
    if (!sector || !region) {
      fail(`"${id}": sector and region are required; row skipped.`);
      continue;
    }
    if (type !== "SMB" && type !== "CRE" && type !== "Syndicated") {
      fail(`"${id}": type must be SMB, CRE or Syndicated (got "${type}"); row skipped.`);
      continue;
    }
    const exposureUsd = num(get("exposureUsd"));
    if (exposureUsd === null || exposureUsd <= 0) {
      fail(`"${id}": exposureUsd must be a positive number; row skipped.`);
      continue;
    }
    const annualRatePct = num(get("annualRatePct"));
    if (annualRatePct !== null && (annualRatePct < 0 || annualRatePct > 100)) {
      fail(`"${id}": annualRatePct must be between 0 and 100; row skipped.`);
      continue;
    }
    const remainingTermMonths = int(get("remainingTermMonths"));
    if (remainingTermMonths !== null && remainingTermMonths <= 0) {
      fail(`"${id}": remainingTermMonths must be a positive whole number; row skipped.`);
      continue;
    }
    const dscrCurrent = num(get("dscrCurrent"));
    const dscrCovenant = num(get("dscrCovenant"));
    if ((dscrCurrent === null) !== (dscrCovenant === null)) {
      fail(`"${id}": dscrCurrent and dscrCovenant must be provided together; row skipped.`);
      continue;
    }
    if (dscrCurrent !== null && dscrCurrent <= 0) {
      fail(`"${id}": dscrCurrent must be positive; row skipped.`);
      continue;
    }
    const ltvCurrent = num(get("ltvCurrent"));
    const ltvCovenant = num(get("ltvCovenant"));
    if ((ltvCurrent === null) !== (ltvCovenant === null)) {
      fail(`"${id}": ltvCurrent and ltvCovenant must be provided together; row skipped.`);
      continue;
    }
    if (ltvCurrent !== null && (ltvCurrent < 0 || ltvCurrent > 1)) {
      fail(`"${id}": ltvCurrent must be between 0 and 1; row skipped.`);
      continue;
    }
    const lastPaymentDate = get("lastPaymentDate");
    const nextDueDate = get("nextDueDate");
    if (!isValidDate(lastPaymentDate) || !isValidDate(nextDueDate)) {
      fail(`"${id}": dates must be YYYY-MM-DD; row skipped.`);
      continue;
    }
    const trendRaw = get("paymentTrendDaysLate");
    let paymentTrendDaysLate: number[] = [];
    if (trendRaw) {
      const parts = trendRaw.split(";").map((s) => s.trim());
      const parsed = parts.map((p) => {
        const n = Number(p);
        return p !== "" && Number.isInteger(n) && n >= 0 ? n : null;
      });
      if (parsed.some((n) => n === null)) {
        fail(`"${id}": paymentTrendDaysLate must be semicolon-separated whole days >= 0; row skipped.`);
        continue;
      }
      paymentTrendDaysLate = parsed as number[];
    }

    loans.push({
      id,
      borrower,
      sector,
      region,
      type,
      exposureUsd,
      annualRatePct: annualRatePct ?? undefined,
      remainingTermMonths: remainingTermMonths ?? undefined,
      lastPaymentDate,
      nextDueDate,
      dscr: dscrCurrent !== null && dscrCovenant !== null ? { current: dscrCurrent, covenant: dscrCovenant } : undefined,
      ltv: ltvCurrent !== null && ltvCovenant !== null ? { current: ltvCurrent, covenant: ltvCovenant } : undefined,
      docSignals: {
        loanAgreement: "OK",
        covenantSchedule: "OK",
        insuranceCertificate: "OK",
        borrowerFinancials: "OK"
      },
      paymentTrendDaysLate,
      timeline: [{ date: lastPaymentDate, label: "Imported via CSV", severity: "INFO" }],
      recommendedActions: []
    });
  }

  return { loans, errors };
}
