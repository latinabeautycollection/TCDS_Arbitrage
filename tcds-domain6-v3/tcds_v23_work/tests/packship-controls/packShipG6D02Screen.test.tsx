// G6-D02 (Domain 6.2D G6 closure): after the label pair is accepted, an earlier label-pair refusal must not stay on
// screen (it read "Do not ship the package" once the pair was verified). Harness copied from packShipG6Screen.test.tsx.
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

const verified = () => ({ ...labelTask("SCAN_VERIFIED"), rowVersion: 6, outboundLocation: undefined }) as PackShipTask;
const noStaleText = () => {
  const body = document.body.textContent ?? "";
  expect(body).not.toMatch(/Do not ship the package/);
  expect(body).not.toMatch(/does not belong to this (shipment|package)/);
};

describe("G6-D02 accepted label pair clears the earlier pair refusal", () => {
  it.each(["SHIP_PACKAGE_LABEL_MISMATCH", "SHIP_TRACKING_MISMATCH"])(
    "camera: %s refusal, then the correct pair is accepted -> no refusal banner, no Last refusal card", async (code) => {
    current = labelTask("PRINTED");
    await renderScreen();
    await refuse(code);
    expect(screen.getByRole("alert").textContent).toMatch(/does not belong to this (shipment|package)/);
    await act(async () => { probe.props.onTaskUpdate(verified()); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(lastRefusal()).toBeNull();
    noStaleText();
  });

  it("camera: the refusal does not come back after a network warning, reconnect and Refresh", async () => {
    current = labelTask("PRINTED");
    await renderScreen();
    await refuse("SHIP_PACKAGE_LABEL_MISMATCH");
    await act(async () => { probe.props.onTaskUpdate(verified()); });
    current = verified();
    await goOffline();
    await goOnline();
    await act(async () => { fireEvent.click(screen.getByLabelText("Refresh packing task")); });
    await waitFor(() => expect(taskGets()).toBeGreaterThan(1));
    expect(lastRefusal()).toBeNull();
    noStaleText();
  });

  it("server: the pair is verified elsewhere and a background read brings SCAN_VERIFIED -> the old refusal is hidden", async () => {
    current = labelTask("PRINTED");
    await renderScreen();
    await refuse("SHIP_PACKAGE_LABEL_MISMATCH");
    await refuse("NETWORK_ERROR"); // the refusal moves to the Last refusal card
    expect(lastRefusal()).toBeTruthy();
    current = verified();
    const before = taskGets();
    await foreground();             // background sync: keeps the message slot, only the task changes
    await waitFor(() => expect(taskGets()).toBeGreaterThan(before));
    await waitFor(() => expect(lastRefusal()).toBeNull());
    noStaleText();
  });

  it("server: a refusal still in the banner is hidden once a background read reports SCAN_VERIFIED", async () => {
    current = labelTask("PRINTED");
    await renderScreen();
    await refuse("SHIP_PACKAGE_LABEL_MISMATCH");
    current = verified();
    const before = taskGets();
    await foreground();
    await waitFor(() => expect(taskGets()).toBeGreaterThan(before));
    await waitFor(() => expect(screen.queryByText(/does not belong to this shipment/)).toBeNull());
    noStaleText();
  });

  it("a pair refusal while the pair is closed but NOT verified still says do not ship (HF02 kept)", async () => {
    current = labelTask("UNCERTAIN");
    await renderScreen();
    await refuse("SHIP_PACKAGE_LABEL_MISMATCH");
    expect(screen.getByRole("alert").textContent).toMatch(/closed for this task\. Do not ship the package: contact a supervisor/);
  });

  it("an accepted camera scan clears only business refusals: a network warning stays", async () => {
    current = labelTask("PRINTED");
    await renderScreen();
    const network = resolvePackShipMessage("NETWORK_ERROR");
    await refuse("NETWORK_ERROR");
    expect(screen.getAllByText(network.title).length).toBeGreaterThan(0);
    await act(async () => { probe.props.onTaskUpdate(verified()); });
    expect(screen.getAllByText(network.title).length).toBeGreaterThan(0);
  });

  it("an accepted camera scan at an earlier step clears a business refusal too (item step)", async () => {
    current = task({ sourceVerified: true, rowVersion: 5 });
    await renderScreen();
    await refuse("PACK_WRONG_SERIALIZED_ITEM");
    expect(screen.getByRole("alert")).toBeTruthy();
    await act(async () => { probe.props.onTaskUpdate(task({ sourceVerified: true, rowVersion: 6,
      items: [{ itemId: "I1", internalBarcode: "PSTEST-ITEM-1", title: "TEST ITEM", quantity: 1, verified: true }] } as Partial<PackShipTask>)); });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(lastRefusal()).toBeNull();
  });
});
