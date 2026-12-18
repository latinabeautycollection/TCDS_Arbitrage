import type { PackShipTask } from '../types/packShipTypes';
import type { PackShipMessage } from '../types/packShipMessages';
import { PAIRABLE_LABEL_STATUSES } from '../controls/packShipStepGuidance';

/**
 * G6-HF03: the last actionable refusal is kept apart from the screen's single message slot, which network warnings,
 * reconnect re-reads and Refresh reuse. Display only: it carries no claim, scan permission or business authority, and
 * nothing is restored from it.
 */
export type LastPackShipRefusal = {
  readonly taskId: string;
  readonly message: PackShipMessage;
  /** When this device received the refusal (ISO 8601). */
  readonly receivedAt: string;
};

/** Pack/Ship codes that are not a refusal the operator acts on: connectivity, device, uncertain or transient states. */
const NOT_ACTIONABLE = new Set([
  'PACK_SCANNER_OFFLINE', 'PACK_PRINTER_OFFLINE', 'PACK_SCALE_OFFLINE', 'PACK_EVIDENCE_PENDING',
  'SHIP_CARRIER_API_UNAVAILABLE', 'SHIP_LABEL_PURCHASE_UNCERTAIN',
]);

/** A business refusal from the Pack/Ship authority (PACK_* / SHIP_*), not a network, session or claim state. */
export function isActionablePackShipRefusal(message: PackShipMessage): boolean {
  return /^(PACK|SHIP)_[A-Z0-9_]+$/.test(message.code) && !NOT_ACTIONABLE.has(message.code);
}

export function rememberPackShipRefusal(
  previous: LastPackShipRefusal | null,
  taskId: string,
  message: PackShipMessage,
  now: Date = new Date(),
): LastPackShipRefusal | null {
  if (!taskId || !isActionablePackShipRefusal(message)) return previous;
  return { taskId, message, receivedAt: now.toISOString() };
}

const PAIR_REFUSALS = new Set(['SHIP_TRACKING_MISMATCH', 'SHIP_PACKAGE_LABEL_MISMATCH']);
const PAIR_CLOSED_NEXT_ACTION =
  'Scanning this label pair is closed for this task. Do not ship the package: contact a supervisor.';

/**
 * G6-HF02: a label-pair refusal invites a re-scan only while the server still allows the pair to be scanned
 * (the label is in a pairable state). Otherwise it never suggests a retry that would bypass a hold.
 */
export function pairRefusalGuidance(
  message: PackShipMessage,
  labelStatus: PackShipTask['carrierLabel']['status'] | undefined,
): PackShipMessage {
  if (!PAIR_REFUSALS.has(message.code)) return message;
  if (labelStatus && PAIRABLE_LABEL_STATUSES.has(labelStatus)) return message;
  return { ...message, nextAction: PAIR_CLOSED_NEXT_ACTION };
}

/**
 * G6-D02: once the server reports the label pair as SCAN_VERIFIED, an earlier label-pair refusal is out of date.
 * It is never shown again (as the banner or the Last refusal card), so it cannot tell the operator not to ship a
 * package whose pair the server has accepted.
 */
export function isSupersededPairRefusal(
  message: PackShipMessage,
  labelStatus: PackShipTask['carrierLabel']['status'] | undefined,
): boolean {
  return PAIR_REFUSALS.has(message.code) && labelStatus === 'SCAN_VERIFIED';
}
