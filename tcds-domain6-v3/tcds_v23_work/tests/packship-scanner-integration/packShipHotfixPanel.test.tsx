// HF-02 (Domain 6.2D V1.3 hotfix): PackShipScannerPanel decision handling with a fake scanner hook.
// Regression tests 3, 6, 8, 10, 11 and 12 (panel side) of the V1.3 hotfix directive.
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

describe("HF-02 panel: Pack/Ship opts into single-flight", () => {
  it("the panel asks the hook for single-flight dispatch", () => {
    render(<PackShipScannerPanel {...props()} task={task()} />);
    expect(hookCalls[0]!.options.singleFlightUntilRestart).toBe(true);
  });
});

describe("HF-02 panel: REJECTED", () => {
  it("T06 a refusal stops the camera, shows the authoritative reason and offers Scan Again", async () => {
    const p = props();
    nextDecision = decide("REJECTED", "PACK_WRONG_SERIALIZED_ITEM", "RESUME_SAME_PROFILE");
    render(<PackShipScannerPanel {...p} task={task()} />);
    await waitFor(() => expect(anyStopped()).toBe(true));
    expect(p.onError).toHaveBeenCalledWith(expect.objectContaining({ code: "PACK_WRONG_SERIALIZED_ITEM" }));
    expect(screen.getByText("PACK_WRONG_SERIALIZED_ITEM")).toBeTruthy();
    const again = screen.getByRole("button", { name: "Scan Again" }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
    await act(async () => { fireEvent.click(again); });
    // intentional restart: the old session is stopped first, then the same profile begins again
    await waitFor(() => expect(last().begin).toHaveBeenCalledTimes(1));
    expect(last().stop.mock.invocationCallOrder[0]).toBeLessThan(last().begin.mock.invocationCallOrder[0]);
  });
});

describe("HF-02 panel: nextAction contract", () => {
  it("T11 REFRESH_WORKFLOW (STALE_STATE): refreshes the task; Scan Again waits until the refresh settles", async () => {
    let finish!: () => void;
    const p = props({ onRefresh: vi.fn(() => new Promise<void>((r) => { finish = r; })) });
    nextDecision = decide("STALE_STATE", "PACKSHIP_ROW_VERSION_CONFLICT", "REFRESH_WORKFLOW");
    render(<PackShipScannerPanel {...p} task={task()} />);
    await waitFor(() => expect(p.onRefresh).toHaveBeenCalledTimes(1));
    expect((screen.getByRole("button", { name: "Scan Again" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Refreshing the task before the next scan/)).toBeTruthy();
    await act(async () => { finish(); });
    await waitFor(() => expect((screen.getByRole("button", { name: "Scan Again" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("T11 SUPERVISOR_REVIEW: no Scan Again until a newer authoritative task snapshot arrives", async () => {
    const p = props();
    nextDecision = decide("REVIEW_REQUIRED", "PACK_EXTRA_ITEM", "SUPERVISOR_REVIEW");
    const { rerender } = render(<PackShipScannerPanel {...p} task={task()} />);
    await waitFor(() => expect(screen.getByText(/Supervisor review is required/)).toBeTruthy());
    expect((screen.getByRole("button", { name: "Scan Again" }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<PackShipScannerPanel {...p} task={task({ rowVersion: 8, lastUpdatedAt: "2026-12-03T00:05:00Z" })} />);
    await waitFor(() => expect((screen.getByRole("button", { name: "Scan Again" }) as HTMLButtonElement).disabled).toBe(false));
  });

  it("T11 REAUTHENTICATE: stops, reports SESSION_EXPIRED, no Scan Again", async () => {
    const p = props();
    nextDecision = decide("BLOCKED", "AUTH_REQUIRED", "REAUTHENTICATE");
    render(<PackShipScannerPanel {...p} task={task()} />);
    await waitFor(() => expect(p.onError).toHaveBeenCalledWith(expect.objectContaining({ code: "SESSION_EXPIRED" })));
    expect(anyStopped()).toBe(true);
    expect((screen.getByRole("button", { name: "Scan Again" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Sign in again before scanning/)).toBeTruthy();
  });

  it("T11 STOP_SCANNER (BLOCKED, e.g. capture policy refused): stops; restart is the operator's choice", async () => {
    const p = props();
    nextDecision = decide("BLOCKED", "CAPTURE_POLICY_SNAPSHOT_UNAVAILABLE", "STOP_SCANNER");
    render(<PackShipScannerPanel {...p} task={task()} />);
    await waitFor(() => expect(anyStopped()).toBe(true));
    expect((screen.getByRole("button", { name: "Scan Again" }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe("HF-02 panel: RECONCILING and in-flight", () => {
  it("T08 an unknown outcome: camera stopped, only Reconcile Same Scan offered, nothing reported as refused", async () => {
    const p = props();
    nextDecision = decide("RECONCILING", "REQUEST_TIMEOUT", "RECONCILE");
    nextCaptureState = "RECONCILING"; nextRetryAvailable = true;
    render(<PackShipScannerPanel {...p} task={task()} />);
    await waitFor(() => expect(anyStopped()).toBe(true));
    expect(screen.getByRole("button", { name: "Reconcile Same Scan" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Scan Again|Start \/ Continue/ })).toBeNull();
    expect(p.onError).not.toHaveBeenCalled();
    expect(p.onScanActivityChange).toHaveBeenLastCalledWith(true);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Reconcile Same Scan" })); });
    expect(last().retry).toHaveBeenCalledTimes(1);
    expect(last().begin).not.toHaveBeenCalled();
  });

  it("T03 while a scan is validating the screen is told a scan is in flight, and Start is unavailable", async () => {
    const p = props();
    nextCaptureState = "VALIDATING";
    render(<PackShipScannerPanel {...p} task={task()} />);
    await waitFor(() => expect(p.onScanActivityChange).toHaveBeenLastCalledWith(true));
    expect((screen.getByRole("button", { name: /Start \/ Continue Camera Scan/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("an idle camera is not an in-flight scan", async () => {
    const p = props();
    render(<PackShipScannerPanel {...p} task={task()} />);
    await waitFor(() => expect(p.onScanActivityChange).toHaveBeenLastCalledWith(false));
  });
});

describe("HF-02 panel: accepted scans and terminal state", () => {
  it("T09/T10 ACCEPTED tracking: camera stops, tracking is held as its own observation, the package is a separate later step", async () => {
    const p = props();
    const labelTask = task({ items: [{ itemId: "I1", internalBarcode: "TCDS-I1", title: "Item", quantity: 1, verified: true }] });
    const { rerender } = render(<PackShipScannerPanel {...p} task={labelTask} />);
    await waitFor(() => expect(hookCalls[hookCalls.length - 1]!.context.workflowStep).toBe("PACK_TRACKING_LABEL"));
    nextDecision = { outcome: "ACCEPTED", reasonCode: "TRACKING_SCAN_CAPTURED", nextAction: "PAUSE_FOR_DOMAIN_STEP",
      result: { trackingBarcode: "1Z999", labelPairId: "11111111-1111-4111-8111-111111111111", observationId: "OBS-TRACKING",
        capturedAt: "2026-12-03T00:00:00Z", provider: "scandit", symbology: "CODE128",
        trackingClientOperationId: "11111111-1111-4111-8111-111111111111", trackingCorrelationId: "22222222-2222-4222-8222-222222222222" } };
    const trackingScanner = last();
    rerender(<PackShipScannerPanel {...p} task={labelTask} />);
    await waitFor(() => expect(hookCalls[hookCalls.length - 1]!.context.workflowStep).toBe("PACK_PACKAGE"));
    expect(trackingScanner.stop).toHaveBeenCalled();
    expect(p.onTaskUpdate).not.toHaveBeenCalled();     // the tracking half alone changes nothing on the server
    expect(hookCalls[hookCalls.length - 1]!.context.adapterContext.trackingEvidence?.observationId).toBe("OBS-TRACKING");
  });

  it("T12 OUTBOUND_STAGED: no camera action is offered", () => {
    render(<PackShipScannerPanel {...props()} task={task({ taskStatus: "OUTBOUND_STAGED", carrierLabel: { status: "SCAN_VERIFIED", trackingNumber: "1Z999" } })} />);
    expect(screen.getByText("No camera action is currently authorized")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Start \/ Continue|Scan Again/ })).toBeNull();
  });
});
