// G6-HF02 / G6-HF03 (Domain 6.2D G6 closure): label-pair refusal guidance and refusal persistence in PackShipScreen.
// Same harness as packShipHotfixRefresh.test.tsx: the camera panel is a probe whose callbacks the test drives exactly
// as the real panel does (onError for a settled refusal, onTaskUpdate for an accepted scan).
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


import { PackShipApiError } from "../../src/features/packShip/services/packShipApi";
import { resolvePackShipMessage } from "../../src/features/packShip/messages/packShipMessageCatalog";

const refuse = async (code: string) => { await act(async () => { probe.props.onError(new PackShipApiError(code)); }); };
const goOffline = async () => { await act(async () => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false }); window.dispatchEvent(new Event("offline")); }); };
const goOnline = async () => { await act(async () => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true }); window.dispatchEvent(new Event("online")); }); };
const lastRefusal = () => screen.queryByRole("region", { name: "Last refusal" });
const labelTask = (status: PackShipTask["carrierLabel"]["status"]) => task({
  shipmentId: "S1", sourceVerified: true, sealed: true, taskStatus: "PACKED",
  items: [{ itemId: "I1", internalBarcode: "PSTEST-ITEM-1", title: "TEST ITEM", quantity: 1, verified: true }],
  carrierLabel: { status, trackingNumber: "1ZPSTEST7548270245", printJobId: "PJ1" },
} as Partial<PackShipTask>);

describe("G6-HF02 label-pair refusal guidance", () => {
  it("SHIP_PACKAGE_LABEL_MISMATCH says verification restarts with the tracking label, then the package", () => {
    const m = resolvePackShipMessage("SHIP_PACKAGE_LABEL_MISMATCH");
    expect(m.nextAction).toMatch(/starts again from the tracking label/);
    expect(m.nextAction.indexOf("tracking label")).toBeLessThan(m.nextAction.indexOf("package barcode"));
    expect(m.nextAction).not.toMatch(/scan the package barcode again/);
  });

  it("SHIP_TRACKING_MISMATCH while the pair is open: a banner explaining how to correct a wrong-label scan, no dead-end sheet", async () => {
    current = labelTask("PRINTED");
    await renderScreen();
    await refuse("SHIP_TRACKING_MISMATCH");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/scan the carrier tracking label on this package again, then its TCDS package barcode/);
    expect(alert.textContent).toMatch(/belongs to another shipment, do not ship it: contact a supervisor/);
    expect(screen.queryByRole("button", { name: "Start Investigation" })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(probe.props.disabled).toBe(false); // the existing authority still permits the retry
  });

  it("SHIP_TRACKING_MISMATCH once the pair is closed by the server: no retry suggested, supervisor only", async () => {
    current = labelTask("UNCERTAIN");
    await renderScreen();
    await refuse("SHIP_TRACKING_MISMATCH");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/closed for this task\. Do not ship the package: contact a supervisor/);
    expect(alert.textContent).not.toMatch(/again/);
  });
});

describe("G6-HF03 refusal persistence", () => {
  it("a refusal stays reviewable through offline, an offline warning and reconnect + Refresh", async () => {
    current = labelTask("SCAN_VERIFIED");
    await renderScreen();
    await refuse("PACK_WRONG_OUTBOUND_LOCATION");
    expect(screen.getByText("This is not an outbound staging location")).toBeTruthy();
    await goOffline();
    await refuse("OFFLINE_VALIDATION_UNAVAILABLE");      // the network warning takes the message slot
    expect(screen.getByText(/Offline — carrier and shipment actions are blocked/)).toBeTruthy();
    expect(lastRefusal()?.textContent).toMatch(/This is not an outbound staging location/);
    await goOnline();
    await act(async () => { fireEvent.click(screen.getByLabelText("Refresh packing task")); }); // clears the message slot
    await waitFor(() => expect(screen.queryByText(/Offline —/)).toBeNull());
    const card = lastRefusal();
    expect(card?.textContent).toMatch(/This is not an outbound staging location/);
    expect(card?.textContent).toMatch(/Next step: Scan an outbound staging location\./);
    expect(card?.textContent).toMatch(/PACK_WRONG_OUTBOUND_LOCATION/);
  });

  it("the remembered refusal restores no authority: review only, and current task state still decides", async () => {
    current = labelTask("SCAN_VERIFIED");
    await renderScreen();
    await refuse("PACK_WRONG_OUTBOUND_LOCATION");
    await refuse("NETWORK_ERROR");
    const card = lastRefusal()!;
    expect(Array.from(card.querySelectorAll("button")).map((b) => b.getAttribute("aria-label"))).toEqual(["Dismiss last refusal"]);
    // Losing the session still locks the camera and protected actions, whatever the card says.
    route = (c) => (c.method === "GET" && c.url.endsWith(`/api/v1/packing/tasks/${TASK}`) ? fail(401, "SESSION_EXPIRED") : undefined);
    await act(async () => { fireEvent.click(screen.getByLabelText("Refresh packing task")); });
    await waitFor(() => expect(probe.props.disabled).toBe(true));
    expect(lastRefusal()?.textContent).toMatch(/This is not an outbound staging location/);
  });

  it("network, timeout and session codes are never remembered as a refusal", async () => {
    await renderScreen();
    for (const code of ["NETWORK_ERROR", "REQUEST_TIMEOUT", "OFFLINE_VALIDATION_UNAVAILABLE", "SESSION_EXPIRED", "PACKSHIP_TASK_CLAIMED_BY_OTHER"]) await refuse(code);
    await refuse("UNKNOWN_ERROR");
    expect(lastRefusal()).toBeNull();
  });

  it("an accepted scan supersedes the refusal; Dismiss removes it", async () => {
    await renderScreen();
    await refuse("PACK_WRONG_SOURCE");
    await refuse("NETWORK_ERROR");
    expect(lastRefusal()).toBeTruthy();
    await act(async () => { probe.props.onTaskUpdate(task({ rowVersion: 6, sourceVerified: true })); });
    expect(lastRefusal()).toBeNull();
    await refuse("PACK_WRONG_SERIALIZED_ITEM");
    await refuse("NETWORK_ERROR");
    await act(async () => { fireEvent.click(screen.getByLabelText("Dismiss last refusal")); });
    expect(lastRefusal()).toBeNull();
  });

  it("the card is not shown twice while the refusal is still the banner on screen", async () => {
    await renderScreen();
    await refuse("PACK_WRONG_SOURCE");
    expect(screen.getByText("This is not the source for this task")).toBeTruthy();
    expect(lastRefusal()).toBeNull();
  });
});
