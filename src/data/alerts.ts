import type { Alert } from "../types";
import { LOANS } from "./loans";
import { deriveAlerts } from "../utils/alerts";

export { deriveAlerts } from "../utils/alerts";

// Alerts are derived from the scored portfolio by rule (see
// ../utils/alerts) — there is no hardcoded alert list anymore.
export const ALERTS: Alert[] = deriveAlerts(LOANS);
