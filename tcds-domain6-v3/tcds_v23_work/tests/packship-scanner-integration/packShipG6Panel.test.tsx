// G6-HF01 (Domain 6.2D G6 closure): the first tracking scan is shown as provisional, never as accepted or verified.
// Same fake scanner hook as packShipHotfixPanel.test.tsx.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PackShipTask } from "../../src/features/packShip/types/packShipTypes";
import type { WorkflowScanDecision } from "../../src/lib/scanning/workflow/contracts/WorkflowScanDecision";

const hookCalls: Array<{ context: any; options: any; scanner: any }> = [];
let nextDecision: WorkflowScanDecision | null = null;
let nextCaptureState = "IDLE";
let nextRetryAvailable = false;

vi.mock("../../src/hooks/useWarehouseWorkflowScanner", () => ({
  useWarehouseWorkflowScanner: (options: any) => {
    const scanner = {
      viewportRef: vi.fn(),
      status: { phase: "SCANNING", permission: "GRANTED", provider: "test", cameraOn: true, captureEnabled: true, viewAttached: true,
        torchAvailable: false, torchOn: false, zoomAvailable: false, backgroundSuspended: false, lastChangedAt: "2026-12-03T00:00:00Z" },
      runtimeStatus: {} as any, providerMetadata: null, observation: null,
      decision: nextDecision, captureState: nextCaptureState, retryAvailable: nextRetryAvailable,
      begin: vi.fn(async () => undefined), retry: vi.fn(async () => undefined), start: vi.fn(async () => undefined),
      pause: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), stop: vi.fn(async () => undefined),
      setTorch: vi.fn(async () => undefined), clearObservation: vi.fn(),
    };
    hookCalls.push({ context: options.context, options, scanner });
    return scanner;
  },
}));

import { PackShipScannerPanel } from "../../src/features/packShip/components/PackShipScannerPanel";

function task(overrides: Partial<PackShipTask> = {}): PackShipTask {
  return {
    taskId: "T1", taskNumber: "PACK-1", orderId: "O1", orderNumber: "ORDER-1", shipmentId: "S1", facilityCode: "LV2TEST",
    stationCode: "PACK-01", employeeName: "Operator", claimExpiresAt: "2026-12-03T12:00:00Z", rowVersion: 7, stage: "CONTENTS",
    sourceBarcode: "PACK-STAGE-1", sourceVerified: true,
    items: [{ itemId: "I1", internalBarcode: "TCDS-I1", title: "Item", quantity: 1, verified: false }],
    packageBarcode: "PKG-1", itemLabelStatus: "VERIFIED",
    measurement: { source: "MEASURED", stable: true, weightLb: 1, lengthIn: 1, widthIn: 1, heightIn: 1 },
    evidence: { required: 0, accepted: 0, pending: 0, rejected: 0, integrityVerified: true }, sealed: true,
    address: { status: "VALIDATED" },
    protection: { declaredValue: 100, insuranceRequired: false, deliveryConfirmationRequired: false, signatureRequired: false, restrictedDeliveryRequired: false, routing: "AUTO_APPROVE", reasons: [] },
    rates: [], carrierLabel: { status: "PRINTED", trackingNumber: "1Z999", printJobId: "PJ1" },
    readiness: { api: "READY", postgres: "READY", scanner: "READY", scale: "READY", printer: "READY", gateway: "READY", network: "READY" },
    completionGates: [], localPendingCount: 0, lastUpdatedAt: "2026-12-03T00:00:00Z", taskStatus: "CONTENTS_VERIFYING",
    ...overrides,
  } as PackShipTask;
}
const authority = { resolveIntentPolicy: vi.fn(async () => ({})) } as any;
const last = () => hookCalls[hookCalls.length - 1]!.scanner;
/** The fake hook returns a fresh scanner object per render; "stopped" means stop() was called on any of them. */
const anyStopped = () => hookCalls.some((h) => h.scanner.stop.mock.calls.length > 0);
function props(o: Record<string, unknown> = {}) {
  return { capturePolicyAuthority: authority, onTaskUpdate: vi.fn(), onRefresh: vi.fn(async () => undefined), onError: vi.fn(),
    onReconciliationChange: vi.fn(), onScanActivityChange: vi.fn(), ...o };
}
const decide = (outcome: WorkflowScanDecision["outcome"], reasonCode: string, nextAction: WorkflowScanDecision["nextAction"]) =>
  ({ outcome, reasonCode, nextAction }) as WorkflowScanDecision;

beforeEach(() => {
  hookCalls.length = 0; nextDecision = null; nextCaptureState = "IDLE"; nextRetryAvailable = false;
  vi.stubEnv("VITE_SCANDIT_WORKFLOW_PACK_SHIP", "true");
});


const trackingDecision = (): WorkflowScanDecision => ({ outcome: "ACCEPTED", reasonCode: "TRACKING_SCAN_CAPTURED", nextAction: "PAUSE_FOR_DOMAIN_STEP",
  result: { trackingBarcode: "1ZPSTEST7548270245", labelPairId: "11111111-1111-4111-8111-111111111111", observationId: "OBS-TRACKING",
    capturedAt: "2026-12-03T00:00:00Z", provider: "scandit", symbology: "CODE128",
    trackingClientOperationId: "11111111-1111-4111-8111-111111111111", trackingCorrelationId: "22222222-2222-4222-8222-222222222222" } } as WorkflowScanDecision);
const labelTask = () => task({ items: [{ itemId: "I1", internalBarcode: "TCDS-I1", title: "Item", quantity: 1, verified: true }] });

describe("G6-HF01 provisional tracking wording", () => {
  it("after the tracking scan the panel says 'Tracking scanned — not yet verified' and never 'Tracking captured'", async () => {
    const p = props();
    const { rerender } = render(<PackShipScannerPanel {...p} task={labelTask()} />);
    await waitFor(() => expect(hookCalls[hookCalls.length - 1]!.context.workflowStep).toBe("PACK_TRACKING_LABEL"));
    nextDecision = trackingDecision();
    rerender(<PackShipScannerPanel {...p} task={labelTask()} />);
    await waitFor(() => expect(hookCalls[hookCalls.length - 1]!.context.workflowStep).toBe("PACK_PACKAGE"));
    expect(screen.getAllByText("Tracking scanned — not yet verified").length).toBeGreaterThan(0);
    expect(screen.queryByText(/tracking captured/i)).toBeNull();
    expect(p.onTaskUpdate).not.toHaveBeenCalled(); // pairing and backend authority unchanged: nothing is written yet
  });

  it("the decision line for a tracking capture does not read ACCEPTED", async () => {
    nextDecision = trackingDecision();
    render(<PackShipScannerPanel {...props()} task={labelTask()} />);
    await waitFor(() => expect(screen.getAllByText("Tracking scanned — not yet verified").length).toBeGreaterThan(0));
    expect(screen.queryByText("ACCEPTED")).toBeNull();
  });

  it("other accepted scans still show the authoritative outcome", async () => {
    nextDecision = { outcome: "ACCEPTED", reasonCode: "SCAN_ACCEPTED", nextAction: "PAUSE_FOR_DOMAIN_STEP", result: task({ rowVersion: 8 }) } as WorkflowScanDecision;
    render(<PackShipScannerPanel {...props()} task={task()} />);
    await waitFor(() => expect(screen.getByText("ACCEPTED")).toBeTruthy());
    expect(screen.queryByText("Tracking scanned — not yet verified")).toBeNull();
  });
});
