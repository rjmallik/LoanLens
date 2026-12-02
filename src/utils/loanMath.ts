// Loan math: standard amortisation, default-probability and expected-loss
// helpers. Pure functions — no hardcoded loan values.

export type AmortizationRow = {
  month: number;
  payment: number;
  interest: number;
  principal: number;
  balance: number;
};

/**
 * Standard amortising monthly payment for a fixed-rate loan.
 * rate 0 -> principal / months (no interest). months <= 0 -> 0.
 */
export function monthlyPayment(principal: number, annualRatePct: number, months: number): number {
  if (months <= 0 || principal <= 0) return 0;
  if (annualRatePct === 0) return principal / months;
  const r = annualRatePct / 100 / 12;
  const factor = Math.pow(1 + r, months);
  return (principal * r * factor) / (factor - 1);
}

/**
 * Remaining balance after `paymentsMade` monthly payments on a loan of
 * `monthsTotal` months. 0 once the term is fully paid; the original
 * principal when no payments have been made.
 */
export function balanceAfterPayments(
  principal: number,
  annualRatePct: number,
  monthsTotal: number,
  paymentsMade: number
): number {
  if (principal <= 0) return 0;
  if (paymentsMade <= 0) return principal;
  if (monthsTotal <= 0 || paymentsMade >= monthsTotal) return 0;
  if (annualRatePct === 0) {
    return Math.max(0, principal - (principal / monthsTotal) * paymentsMade);
  }
  const r = annualRatePct / 100 / 12;
  const payment = monthlyPayment(principal, annualRatePct, monthsTotal);
  const factor = Math.pow(1 + r, paymentsMade);
  return Math.max(0, principal * factor - payment * ((factor - 1) / r));
}

/**
 * Total interest still to be paid over `monthsRemaining` months on the
 * given remaining principal. monthlyPayment * months - principal,
 * floored at 0.
 */
export function totalInterestRemaining(
  principal: number,
  annualRatePct: number,
  monthsRemaining: number
): number {
  if (principal <= 0 || monthsRemaining <= 0) return 0;
  return Math.max(0, monthlyPayment(principal, annualRatePct, monthsRemaining) * monthsRemaining - principal);
}

/**
 * Probability of default from a 0..100 risk score, via a logistic curve
 * centred at score 55 with scale 12: PD = 1 / (1 + exp(-(score - 55) / 12)).
 * A score of 55 maps to PD 0.50; a score of 30 to ~0.11 and a score of 80
 * to ~0.89 before clamping. Clamped to [0.002, 0.85] so no loan is ever
 * modelled as risk-free or as a certain default.
 */
export function pdFromScore(score: number): number {
  const pd = 1 / (1 + Math.exp(-(score - 55) / 12));
  return Math.min(0.85, Math.max(0.002, pd));
}

/**
 * Loss-given-default from loan-to-value: higher leverage means less
 * collateral cover, hence a higher share lost on default. No LTV
 * reported defaults to 0.45 (unsecured-style midpoint).
 */
export function lgdFromLtv(ltv?: number): number {
  if (ltv === undefined || ltv === null) return 0.45;
  if (ltv >= 0.8) return 0.65;
  if (ltv >= 0.7) return 0.55;
  if (ltv >= 0.6) return 0.45;
  return 0.35;
}

/** Expected loss = PD * LGD * exposure. */
export function expectedLoss(exposureUsd: number, score: number, ltv?: number): number {
  return pdFromScore(score) * lgdFromLtv(ltv) * exposureUsd;
}

/**
 * Full amortisation schedule. Amounts are rounded to cents; the final
 * month's principal is adjusted so the closing balance is exactly 0.
 */
export function amortizationSchedule(
  principal: number,
  annualRatePct: number,
  months: number
): AmortizationRow[] {
  if (months <= 0 || principal <= 0) return [];
  const r = annualRatePct / 100 / 12;
  const payment = monthlyPayment(principal, annualRatePct, months);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const rows: AmortizationRow[] = [];
  let balance = principal;
  for (let month = 1; month <= months; month++) {
    const interest = round2(balance * r);
    let principalPaid = round2(payment - interest);
    if (month === months) {
      // Final month clears whatever is left (rounding drift included).
      principalPaid = round2(balance);
    }
    balance = round2(balance - principalPaid);
    rows.push({
      month,
      payment: round2(month === months ? interest + principalPaid : payment),
      interest,
      principal: principalPaid,
      balance: Math.max(0, balance)
    });
  }
  return rows;
}
