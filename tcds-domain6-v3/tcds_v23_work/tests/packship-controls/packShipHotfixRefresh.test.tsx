// HF-01 (Domain 6.2D V1.3 hotfix): non-destructive background refresh in PackShipScreen.
// Regression tests 1, 2, 3, 4, 5 and 14 of the V1.3 hotfix directive. The camera panel is replaced by a probe that
// records mounts/unmounts and lets the test report scan activity exactly as the real panel does.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PackShipTask } from "../../src/features/packShip/types/packShipTypes";

vi.mock("../../src/components/AppHeader", () => ({ AppHeader: () => null }));

const probe = vi.hoisted(() => ({ mounts: 0, unmounts: 0, props: null as any }));
vi.mock("../../src/features/packShip/components/PackShipScannerPanel", async () => {
  const R = await import("react");
  return {
    PackShipScannerPanel: (props: any) => {
      probe.props = props;
      R.useEffect(() => { probe.mounts += 1; return () => { probe.unmounts += 1; }; }, []);
      return R.createElement("section", { "aria-label": "camera probe" }, `camera disabled=${String(props.disabled)}`);
    },
  };
});

let PackShipScreen: typeof import("../../src/features/packShip/PackShipScreen").PackShipScreen;
beforeAll(async () => {
  vi.stubEnv("VITE_SCANDIT_WORKFLOW_PACK_SHIP", "true");   // read at module load
  ({ PackShipScreen } = await import("../../src/features/packShip/PackShipScreen"));
});

const TASK = "91093299-c815-4b39-8beb-e9103cb9f3ba";
const future = () => new Date(Date.now() + 10 * 60_000).toISOString();
function task(o: Partial<PackShipTask> = {}): PackShipTask {
  return {
    taskId: TASK, taskNumber: "PK-261203-91093299C8", orderId: "O1", orderNumber: "PSTEST-12030900", facilityCode: "LV2TEST",
    stationCode: "UNASSIGNED", employeeName: "Operator", claimExpiresAt: "", rowVersion: 5, stage: "CONTENTS",
    sourceBarcode: "", sourceVerified: false,
    items: [{ itemId: "I1", internalBarcode: "PSTEST-ITEM-1", title: "TEST ITEM", quantity: 1, verified: false }],
    itemLabelStatus: "ACTIVE_PENDING_PRINT", measurement: { source: "PENDING", stable: false },
    evidence: { required: 0, accepted: 0, pending: 0, rejected: 0, integrityVerified: false }, sealed: false,
    address: { status: "NOT_STARTED" },
    protection: { declaredValue: 0, insuranceRequired: false, deliveryConfirmationRequired: false, signatureRequired: false, restrictedDeliveryRequired: false, routing: "PENDING", reasons: [] },
    rates: [], carrierLabel: { status: "NOT_PURCHASED" },
    readiness: { api: "READY", postgres: "READY", scanner: "UNKNOWN", scale: "UNKNOWN", printer: "UNKNOWN", gateway: "UNKNOWN", network: "READY" },
    completionGates: [], localPendingCount: 0, lastUpdatedAt: "2026-12-03T09:00:00Z", operationalMessages: [],
    taskStatus: "CONTENTS_VERIFYING", claim: { heldBySession: true, expired: false, expiresAt: future() }, manualWeightApproval: null, ...o,
  } as PackShipTask;
}

type Call = { url: string; method: string };
let calls: Call[] = [];
let route: (c: Call) => Promise<Response> | undefined;
let current: PackShipTask;
const ok = (body: unknown) => Promise.resolve({ ok: true, status: 200, json: async () => body, headers: { get: () => null } } as unknown as Response);
const fail = (status: number, code: string) => Promise.resolve({ ok: false, status, json: async () => ({ code }), headers: { get: () => null } } as unknown as Response);
const taskGets = () => calls.filter((c) => c.method === "GET" && c.url.endsWith(`/api/v1/packing/tasks/${TASK}`)).length;
const authority = { resolveIntentPolicy: vi.fn(async () => ({})) } as any;
let visibility: DocumentVisibilityState = "visible";

beforeEach(() => {
  calls = []; route = () => undefined; current = task(); probe.mounts = 0; probe.unmounts = 0; probe.props = null; visibility = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
  vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit = {}) => {
    const c = { url, method: init.method ?? "GET" };
    calls.push(c);
    return route(c) ?? ok(url.includes("/display-evidence")
      ? { contractVersion: "packship.display.v1.1", taskId: TASK, taskRowVersion: current.rowVersion, taskStatus: current.taskStatus,
          trackingNumber: null, measurement: { source: "PENDING", stable: false, manualApprovalId: null } }
      : current);
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function renderScreen() {
  render(<MemoryRouter initialEntries={[`/pack-ship?taskId=${TASK}`]}><PackShipScreen capturePolicyAuthority={authority} /></MemoryRouter>);
  await screen.findByText(current.taskNumber);
  await screen.findByLabelText("camera probe");
}
const foreground = async () => { await act(async () => { visibility = "visible"; document.dispatchEvent(new Event("visibilitychange")); }); };
const scanActivity = async (active: boolean) => { await act(async () => { probe.props.onScanActivityChange(active); }); };

describe("HF-01 background refresh", () => {
  it("T01 returning to the app re-reads the task without unmounting the camera", async () => {
    await renderScreen();
    const before = taskGets();
    current = task({ rowVersion: 6 });
    await foreground();
    await waitFor(() => expect(taskGets()).toBe(before + 1));
    expect(probe.mounts).toBe(1);
    expect(probe.unmounts).toBe(0);
  });

  it("T02 a visible refusal survives an ordinary background refresh, and a failed background read does not replace it", async () => {
    await renderScreen();
    await act(async () => { probe.props.onError(Object.assign(new Error("x"), { code: "PACK_WRONG_SERIALIZED_ITEM" })); });
    route = () => undefined;
    const refusal = () => screen.queryAllByText(/wrong|serial/i).length;
    await waitFor(() => expect(refusal()).toBeGreaterThan(0));
    const shown = refusal();
    await foreground();
    await waitFor(() => expect(taskGets()).toBeGreaterThan(1));
    expect(refusal()).toBe(shown);
    route = (c) => (c.method === "GET" && c.url.endsWith(TASK) ? fail(503, "NETWORK_ERROR") : undefined);
    await foreground();
    await waitFor(() => expect(taskGets()).toBeGreaterThan(2));
    expect(refusal()).toBe(shown);
    expect(probe.unmounts).toBe(0);
  });

  it("T03 refresh is deferred while a scan is in flight and runs once it settles", async () => {
    await renderScreen();
    const before = taskGets();
    await scanActivity(true);
    await foreground();
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(taskGets()).toBe(before);              // nothing while CAPTURED / VALIDATING / RECONCILING
    await scanActivity(false);
    await waitFor(() => expect(taskGets()).toBe(before + 1));
  });

  it("T03b refresh is deferred while an uncertain retry is pending", async () => {
    route = (c) => (c.method === "POST" ? Promise.reject(new DOMException("aborted", "AbortError")) : undefined);
    await renderScreen();
    await act(async () => { fireEvent.change(screen.getByLabelText("Scan tote or item barcode"), { target: { value: "PSTEST-SRC" } }); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Submit scan" })); });
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    const before = taskGets();
    await foreground();
    expect(taskGets()).toBe(before);
  });

  it("T05 an older response can never overwrite a newer snapshot", async () => {
    await renderScreen();
    let releaseOld!: () => void;
    const older = task({ rowVersion: 6 });
    const newer = task({ rowVersion: 7, sourceVerified: true, items: [{ itemId: "I1", internalBarcode: "PSTEST-ITEM-1", title: "TEST ITEM", quantity: 1, verified: true }] });
    let n = 0;
    route = (c) => {
      if (!(c.method === "GET" && c.url.endsWith(TASK))) return undefined;
      n += 1;
      return n === 1 ? new Promise<Response>((r) => { releaseOld = () => r({ ok: true, status: 200, json: async () => older, headers: { get: () => null } } as unknown as Response); })
                     : ok(newer);
    };
    await foreground();                              // read 1 (older), still in flight
    await foreground();                              // read 2 (newer) answers first
    await waitFor(() => expect(screen.getByText("1 / 1")).toBeTruthy());
    await act(async () => { releaseOld(); });
    expect(screen.getByText("1 / 1")).toBeTruthy();   // still the newer state
  });

  it("T04 a lapsed claim disables protected actions at once, even while the re-read is deferred", async () => {
    current = task({ claim: { heldBySession: true, expired: false, expiresAt: new Date(Date.now() + 300).toISOString() } });
    await renderScreen();
    await scanActivity(true);                         // the re-read must wait, the lock must not
    await waitFor(() => expect(screen.getByText(/Your claim on this task has expired/)).toBeTruthy(), { timeout: 3000 });
    expect(probe.props.disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Submit scan" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("camera disabled=true")).toBeTruthy();
  });

  it("T04c a phone whose clock runs ahead does not lock a claim the server still reports as live", async () => {
    current = task({ claim: { heldBySession: true, expired: false, expiresAt: new Date(Date.now() - 60_000).toISOString() } });
    await renderScreen();
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByText(/Your claim on this task has expired/)).toBeNull();
    expect(probe.props.disabled).toBe(false);
  });

  it("T04d the server's expired flag locks immediately", async () => {
    current = task({ claim: { heldBySession: true, expired: true, expiresAt: future() } });
    await renderScreen();
    expect(screen.getByText(/Your claim on this task has expired/)).toBeTruthy();
    expect(probe.props.disabled).toBe(true);
  });

  it("T04b SESSION_EXPIRED from a background read is shown and locks protected actions", async () => {
    await renderScreen();
    route = (c) => (c.method === "GET" && c.url.endsWith(TASK) ? fail(401, "SESSION_EXPIRED") : undefined);
    await foreground();
    await waitFor(() => expect(probe.props.disabled).toBe(true));
    expect(probe.unmounts).toBe(0);
  });

  it("T14 offline: no read while offline; reconnect re-reads", async () => {
    await renderScreen();
    const before = taskGets();
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    await act(async () => { window.dispatchEvent(new Event("offline")); });
    await foreground();
    expect(taskGets()).toBe(before);
    expect(probe.props.disabled).toBe(true);          // offline already disables the camera and controls
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(taskGets()).toBe(before + 1));
    expect(probe.unmounts).toBe(0);
  });

  it("REFRESH_WORKFLOW from the scanner re-reads without the loading skeleton", async () => {
    await renderScreen();
    const before = taskGets();
    await act(async () => { await probe.props.onRefresh(); });
    expect(taskGets()).toBe(before + 1);
    expect(probe.unmounts).toBe(0);
  });
});
