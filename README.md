# LoanLens

Explainable loan monitoring. LoanLens shows a portfolio's health, surfaces early
warnings, and explains every risk call with the evidence behind it.

The key point: **scores are computed, not hardcoded.** Every risk score,
status, explanation and alert is derived from a loan's observed signals by a
pure function in `src/utils/risk.ts`. Change a signal and the score, the
explanations and the alerts change with it. Nothing in the UI is a magic
number typed into a data file.

## Quick start

```bash
npm ci
npm run dev      # Vite dev server
npm run build    # tsc + Vite production build
npm test         # Vitest unit tests (src/**/*.test.ts)
npm run test:watch
```

## How the risk score works

`scoreLoan(loan)` in `src/utils/risk.ts` returns a 0–100 score, a status, a
primary driver, per-driver contributions and explanations. The score is the
sum of five capped subscores:

| Driver | Budget | What it measures |
| --- | --- | --- |
| Payment Drift | 35 | Average lateness (saturates at 8 days), worst single payment (15 days), and whether lateness is trending worse (least-squares slope) |
| Covenant Proximity (DSCR) | 25 | Distance of DSCR from its covenant. A breach scores the full 25; headroom under 3% scores 22, under 7% scores 18, under 12% scores 12, under 25% scores 6. No DSCR reported scores 5 (unmonitored covenant risk, not zero risk) |
| Liquidity Stress (LTV) | 15 | Distance of LTV from its covenant. At or above the covenant scores the full 15; headroom under 3% scores 13, under 7% scores 10, under 12% scores 6. No LTV reported scores 0 |
| Document Gap | 15 | Linear in incompleteness: `(100 - doc completeness %) / 100 * 15`. OK counts 1, OUTDATED 0.5, MISSING 0 |
| Concentration Risk | 10 | Absolute single-name exposure: ≥ $20M scores 10, ≥ $10M scores 7, ≥ $5M scores 4, ≥ $2M scores 2 |

Status thresholds: **≥ 75 At Risk (RED), ≥ 45 Watch (YELLOW), otherwise On Track
(GREEN)**. The primary driver is the largest contribution (ties broken
Payment Drift → Covenant Proximity → Liquidity Stress → Document Gap →
Concentration Risk). Each driver's weight is its share of the total score;
weights sum to exactly 100 whenever the score is above 0, and every
explanation pairs its label and weight with evidence strings that quote the
actual numbers (e.g. `DSCR 1.09 vs covenant 1.15 (5.2% below covenant)`).

`computeRisk` is an alias for `scoreLoan`.

### Default probability and expected loss

`src/utils/loanMath.ts` adds standard loan math on top of the score:

- `monthlyPayment(principal, annualRatePct, months)` — standard amortising
  payment; 0% rate returns `principal / months`.
- `balanceAfterPayments(...)`, `totalInterestRemaining(...)`,
  `amortizationSchedule(...)` — the usual amortisation helpers; the schedule's
  final month is adjusted so the closing balance is exactly 0.
- `pdFromScore(score)` — probability of default from a logistic curve centred
  at score 55 with scale 12 (`PD = 1 / (1 + exp(-(score - 55) / 12))`),
  clamped to **[0.002, 0.85]**.
- `lgdFromLtv(ltv)` — loss given default from leverage: LTV ≥ 0.8 → 0.65,
  ≥ 0.7 → 0.55, ≥ 0.6 → 0.45, below → 0.35; no LTV reported → 0.45.
- `expectedLoss(exposure, score, ltv)` — `PD × LGD × exposure`.

## What-if analysis

Because scoring is a pure function of a loan's signals, any change can be
rescored instantly: take a loan, edit a signal (DSCR, recent lateness, a
document status, exposure), run it through `scoreLoan()`, and read off the new
score, status and primary driver before acting. No stored score ever needs
updating by hand — the score is always recomputed from the signals in front
of you.

## CSV upload

Import extra loans from CSV with `parseLoansCsv(text)` (`src/utils/csv.ts`).
Imported rows are scored with `scoreLoan()` via `scoreImportedLoan()` and
merged into the portfolio by the `useLoans()` hook (`src/hooks/useLoans.ts`),
which persists them in `localStorage` under `loanlens.customLoans.v1`.

Columns (header row required, in this order):

| Column | Meaning |
| --- | --- |
| `id` | Loan id, e.g. `LN-2001` |
| `borrower` | Borrower legal name |
| `sector` | Sector, e.g. `Retail` |
| `region` | Region, e.g. `West` |
| `type` | `SMB`, `CRE` or `Syndicated` |
| `exposureUsd` | Exposure in USD |
| `annualRatePct` | Nominal annual rate, e.g. `7.5` |
| `remainingTermMonths` | Months left on the term |
| `dscrCurrent`, `dscrCovenant` | Current DSCR and its covenant (blank = not reported) |
| `ltvCurrent`, `ltvCovenant` | Current LTV and its covenant (blank = not reported) |
| `lastPaymentDate`, `nextDueDate` | ISO dates (`YYYY-MM-DD`) |
| `paymentTrendDaysLate` | Recent lateness in days, semicolon-separated, e.g. `0;0;1;0;2` |

Example row (also available as `CSV_TEMPLATE`):

```csv
id,borrower,sector,region,type,exposureUsd,annualRatePct,remainingTermMonths,dscrCurrent,dscrCovenant,ltvCurrent,ltvCovenant,lastPaymentDate,nextDueDate,paymentTrendDaysLate
LN-2001,Harbor Bakery LLC,Retail,West,SMB,850000,7.5,24,1.32,1.15,0.61,0.75,2025-12-28,2026-01-28,0;0;1;0;2
```

Rows are validated one by one: invalid rows are skipped and reported in the
returned `errors` (with 1-based data-row numbers). Document signals default
to OK for imported rows because the CSV carries no document columns.

## Alerts

Alerts are derived, not listed: `deriveAlerts(loans)` in `src/utils/alerts.ts`
applies deterministic rules to each scored loan and returns alerts with stable
ids of the form `AL-<loanId>-<ruleSlug>`. `src/data/alerts.ts` is just
`ALERTS = deriveAlerts(LOANS)`. All derived alerts start OPEN; resolving one
is UI state.

| Rule | Severity | Trigger |
| --- | --- | --- |
| `payment-drift` | HIGH | Payment subscore ≥ 20 of 35 |
| `dscr-breach` | HIGH | DSCR below covenant |
| `dscr-proximity` | MED | DSCR headroom under 5% |
| `ltv-proximity` | MED | LTV at/above covenant, or headroom under 2% |
| `docs-missing` | HIGH | Doc completeness under 50% |
| `docs-gap` | MED | Doc completeness 50–75% |
| `concentration` | LOW | Concentration subscore ≥ 7 of 10 (exposure ≥ $10M) |
| `elevated-risk` | HIGH | RED loan (score ≥ 75) with no HIGH alert yet |

Due dates are 10 days out for HIGH, 15 for MED, 30 for LOW, counted from the
alert's creation date (latest WARN/RISK timeline event, else last payment).

## Project structure

```
src/
  components/   Table, KPI bar, risk breakdown chart, alerts, timeline, …
  pages/        Dashboard, LoanDetail, Alerts
  data/         loans.ts (LOAN_INPUTS + LOANS scored by scoreLoan), alerts.ts
  hooks/        useLoans.ts (seed + CSV-imported loans, localStorage)
  utils/
    risk.ts       scoreLoan + subscores + status thresholds
    loanMath.ts   payments, amortisation, PD / LGD / expected loss
    alerts.ts     deriveAlerts + the alert rules
    csv.ts        parseLoansCsv + CSV_COLUMNS / CSV_TEMPLATE
    download.ts   browser file download helper
    format.ts     USD / date formatting
  *.test.ts     Vitest unit tests, next to the code they cover
```

## Tech stack

React 18, Vite 5, TypeScript (strict), Tailwind CSS, React Router 6,
Recharts, Vitest 3. No backend, no database — the seed portfolio is bundled
data and imported loans live in `localStorage`.

## Limitations — read before trusting it

- **Seed data is synthetic.** The 7 built-in loans are illustrative, not a real
  portfolio. Nothing here is underwriting advice.
- **Revenue Volatility is retired as a scored driver.** No revenue series is
  stored on a loan, so it was unmeasurable from the available signals; its
  old weight was not redistributed. The five measurable drivers above are the
  whole model.
- **PD is a logistic mapping, not a calibrated model.** `pdFromScore` maps the
  0–100 score through a fixed logistic curve; it has never been fitted to
  observed defaults. Treat PD and expected loss as relative signals, not
  forecasts.
- **Thresholds are judgement calls.** The subscore bands, the 75/45 status
  cutoffs and the alert triggers are reasonable defaults, not regulatory
  values. If you use this for real decisions, validate them against your own
  portfolio history first.
