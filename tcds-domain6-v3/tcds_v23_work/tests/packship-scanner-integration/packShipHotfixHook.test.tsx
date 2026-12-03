// HF-02 (Domain 6.2D V1.3 hotfix): the Pack/Ship single-flight scanner hook, with the real hook and a fake scanner/coordinator.
// Regression tests 6, 7, 8, 9 and 11 (hook side) of the V1.3 hotfix directive.
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { BarcodeDecodeObservation } from "../../src/lib/scanning/capture/BarcodeDecodeObservation";
import type { WorkflowScanCoordinator, WorkflowScanCoordinatorContext } from "../../src/lib/scanning/workflow/coordinator/WorkflowScanCoordinator";
import type { WorkflowScanDecision } from "../../src/lib/scanning/workflow/contracts/WorkflowScanDecision";

const scannerState = vi.hoisted(() => ({
  observation: null as BarcodeDecodeObservation | null,
  status: {},
  start: vi.fn(async () => {}),
  pause: vi.fn(async () => {}),
  resume: vi.fn(async () => {}),
  stop: vi.fn(async () => {}),
}));
vi.mock("../../src/hooks/useBarcodeScanner", () => ({ useBarcodeScanner: () => scannerState }));

import { useWarehouseWorkflowScanner } from "../../src/hooks/useWarehouseWorkflowScanner";

const context = {
  workflow: "PACK_SHIP",
  workflowEntityId: "T1",
  workflowStep: "PACK_ITEM",
  captureIntent: { intent: "ITEM_ID", mode: "SINGLE", allowedSymbologies: ["CODE128"], allowManualFallback: false },
  captureSource: "SCANDIT_WEB",
  adapterContext: {},
} as unknown as WorkflowScanCoordinatorContext;

const scan = (id: string): BarcodeDecodeObservation =>
  ({ observationId: id, provider: "test", rawValue: id, symbology: "CODE128", capturedAt: "2026-12-03T00:00:00.000Z" }) as BarcodeDecodeObservation;

type FakeCoordinator = WorkflowScanCoordinator & {
  begin: ReturnType<typeof vi.fn>; onObservation: ReturnType<typeof vi.fn>; retry: ReturnType<typeof vi.fn>;
  pendingObservation: BarcodeDecodeObservation | null;
};
function coordinator(decide: (o: BarcodeDecodeObservation) => Promise<WorkflowScanDecision>): FakeCoordinator {
  const c = {
    pendingObservation: null as BarcodeDecodeObservation | null,
    begin: vi.fn(async () => {}),
    onObservation: vi.fn((o: BarcodeDecodeObservation) => decide(o)),
    retry: vi.fn(async (): Promise<WorkflowScanDecision> => {
      c.pendingObservation = null;
      return { outcome: "ACCEPTED", reasonCode: "SCAN_ACCEPTED", nextAction: "PAUSE_FOR_DOMAIN_STEP" };
    }),
  };
  return c as unknown as FakeCoordinator;
}
const accepted: WorkflowScanDecision = { outcome: "ACCEPTED", reasonCode: "SCAN_ACCEPTED", nextAction: "PAUSE_FOR_DOMAIN_STEP" };
const wrongItem: WorkflowScanDecision = { outcome: "REJECTED", reasonCode: "PACK_WRONG_SERIALIZED_ITEM", nextAction: "RESUME_SAME_PROFILE" };

function mount(c: FakeCoordinator, singleFlight = true) {
  const options = { createCoordinator: () => c, context, singleFlightUntilRestart: singleFlight };
  return renderHook(() => useWarehouseWorkflowScanner(options));
}
async function observe(rerender: () => void, id: string) {
  await act(async () => { scannerState.observation = scan(id); rerender(); });
}

beforeEach(() => {
  scannerState.observation = null;
  scannerState.resume.mockClear();
  scannerState.stop.mockClear();
});

describe("HF-02 single-flight: ACCEPTED", () => {
  it("T09 a second observation while the first is dispatching, and any after acceptance, never reach the coordinator", async () => {
    let release!: (d: WorkflowScanDecision) => void;
    const c = coordinator(() => new Promise((r) => { release = r; }));
    const { result, rerender } = mount(c);
    await observe(rerender, "ITEM-1");
    await observe(rerender, "ITEM-1-AGAIN");          // same barcode decoded again while in flight
    expect(c.onObservation).toHaveBeenCalledTimes(1);
    await act(async () => { release(accepted); });
    await waitFor(() => expect(result.current.captureState).toBe("WAREHOUSE_ACCEPTED"));
    await observe(rerender, "ITEM-2");                // still visible after acceptance
    expect(c.onObservation).toHaveBeenCalledTimes(1);
    expect(scannerState.resume).not.toHaveBeenCalled();
  });

  it("T09b after acceptance an intentional begin() re-arms exactly one next dispatch", async () => {
    const c = coordinator(async () => accepted);
    const { result, rerender } = mount(c);
    await observe(rerender, "ITEM-1");
    await waitFor(() => expect(result.current.captureState).toBe("WAREHOUSE_ACCEPTED"));
    await act(async () => { await result.current.begin(); });
    expect(c.begin).toHaveBeenCalledTimes(1);
    await observe(rerender, "ITEM-2");
    await observe(rerender, "ITEM-3");
    await waitFor(() => expect(c.onObservation).toHaveBeenCalledTimes(2));
    expect(c.onObservation.mock.calls.map((x) => (x[0] as BarcodeDecodeObservation).observationId)).toEqual(["ITEM-1", "ITEM-2"]);
  });
});

describe("HF-02 single-flight: REJECTED", () => {
  it("T06 a refusal does not re-arm capture by itself (no automatic resume, later observations ignored)", async () => {
    const c = coordinator(async () => wrongItem);
    const { result, rerender } = mount(c);
    await observe(rerender, "WRONG-1");
    await waitFor(() => expect(result.current.decision?.reasonCode).toBe("PACK_WRONG_SERIALIZED_ITEM"));
    expect(result.current.captureState).toBe("BLOCKED");
    expect(scannerState.resume).not.toHaveBeenCalled();
    await observe(rerender, "WRONG-1-STILL-VISIBLE");
    expect(c.onObservation).toHaveBeenCalledTimes(1);
  });

  it("T07 after Scan Again (begin), the correct scan is dispatched and accepted", async () => {
    const c = coordinator(async (o) => (o.observationId.startsWith("WRONG") ? wrongItem : accepted));
    const { result, rerender } = mount(c);
    await observe(rerender, "WRONG-1");
    await waitFor(() => expect(result.current.captureState).toBe("BLOCKED"));
    await act(async () => { await result.current.begin(); });
    expect(result.current.decision).toBeNull();
    await observe(rerender, "RIGHT-1");
    await waitFor(() => expect(result.current.captureState).toBe("WAREHOUSE_ACCEPTED"));
    expect(c.onObservation).toHaveBeenCalledTimes(2);
  });

  it("T11 other workflows keep the certified RESUME_SAME_PROFILE automatic resume", async () => {
    const c = coordinator(async () => wrongItem);
    const { result, rerender } = mount(c, false);
    await observe(rerender, "WRONG-1");
    await waitFor(() => expect(result.current.decision?.reasonCode).toBe("PACK_WRONG_SERIALIZED_ITEM"));
    expect(scannerState.resume).toHaveBeenCalledTimes(1);
  });
});

describe("HF-02 single-flight: RECONCILING / uncertain", () => {
  it("T08 an unknown outcome blocks new scans and Scan Again; only Reconcile Same Scan resolves it, through the coordinator's pending scan", async () => {
    const c = coordinator(async (o) => {
      c.pendingObservation = o;                       // the coordinator keeps the original observation + operation identity
      return { outcome: "RECONCILING", reasonCode: "REQUEST_TIMEOUT", nextAction: "RECONCILE" };
    });
    const { result, rerender } = mount(c);
    await observe(rerender, "ITEM-1");
    await waitFor(() => expect(result.current.retryAvailable).toBe(true));
    await observe(rerender, "ITEM-OTHER");
    expect(c.onObservation).toHaveBeenCalledTimes(1);
    await act(async () => { await result.current.begin(); });
    expect(c.begin).not.toHaveBeenCalled();           // no restart while the outcome is unknown
    await act(async () => { await result.current.retry(); });
    expect(c.retry).toHaveBeenCalledTimes(1);
    expect(c.retry).toHaveBeenCalledWith(context);    // no new observation, no new operation id from the hook
    expect(c.onObservation).toHaveBeenCalledTimes(1);
    expect(result.current.captureState).toBe("WAREHOUSE_ACCEPTED");
    expect(result.current.retryAvailable).toBe(false);
  });

  it("T03 begin() is refused while a dispatch is still validating", async () => {
    let release!: (d: WorkflowScanDecision) => void;
    const c = coordinator(() => new Promise((r) => { release = r; }));
    const { result, rerender } = mount(c);
    await observe(rerender, "ITEM-1");
    expect(result.current.captureState).toBe("VALIDATING");
    await act(async () => { await result.current.begin(); });
    expect(c.begin).not.toHaveBeenCalled();
    await act(async () => { release(wrongItem); });
    await act(async () => { await result.current.begin(); });
    expect(c.begin).toHaveBeenCalledTimes(1);
  });
});
