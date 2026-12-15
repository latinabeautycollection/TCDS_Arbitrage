// G6 camera findings (Sourabh, 15 Dec, build a24fd85): CAM-01 SDK resume overlay, CAM-02 Start beside Stop,
// CAM-04 unreadable CAPTURING card. Same fake scanner hook as packShipG6Panel.test.tsx, with the phase configurable.
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PackShipTask } from "../../src/features/packShip/types/packShipTypes";

let nextPhase = "IDLE";
let nextCameraOn = false;

vi.mock("../../src/hooks/useWarehouseWorkflowScanner", () => ({
  useWarehouseWorkflowScanner: () => ({
    viewportRef: vi.fn(),
    status: { phase: nextPhase, permission: "GRANTED", provider: "test", cameraOn: nextCameraOn, captureEnabled: nextPhase === "CAPTURING",
      viewAttached: true, torchAvailable: false, torchOn: false, zoomAvailable: false, backgroundSuspended: false },
    runtimeStatus: {} as any, providerMetadata: null, observation: null, decision: null, captureState: "IDLE", retryAvailable: false,
    begin: vi.fn(async () => undefined), retry: vi.fn(async () => undefined), start: vi.fn(async () => undefined),
    pause: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), stop: vi.fn(async () => undefined),
    setTorch: vi.fn(async () => undefined), clearObservation: vi.fn(),
  }),
}));

import { PackShipScannerPanel } from "../../src/features/packShip/components/PackShipScannerPanel";
import { ScannerStatus } from "../../src/components/scanning/ScannerStatus";
import { ScannerPermissionGate } from "../../src/components/scanning/ScannerPermissionGate";

const task = () => ({
  taskId: "T1", taskNumber: "PACK-1", orderId: "O1", orderNumber: "ORDER-1", shipmentId: "S1", facilityCode: "LV2TEST",
  stationCode: "PACK-01", employeeName: "Operator", claimExpiresAt: "2026-12-03T12:00:00Z", rowVersion: 7, stage: "CONTENTS",
  sourceBarcode: "PACK-STAGE-1", sourceVerified: false,
  items: [{ itemId: "I1", internalBarcode: "TCDS-I1", title: "Item", quantity: 1, verified: false }],
  packageBarcode: "PKG-1", itemLabelStatus: "VERIFIED",
  measurement: { source: "MEASURED", stable: true, weightLb: 1, lengthIn: 1, widthIn: 1, heightIn: 1 },
  evidence: { required: 0, accepted: 0, pending: 0, rejected: 0, integrityVerified: true }, sealed: false,
  address: { status: "VALIDATED" },
  protection: { declaredValue: 100, insuranceRequired: false, deliveryConfirmationRequired: false, signatureRequired: false, restrictedDeliveryRequired: false, routing: "AUTO_APPROVE", reasons: [] },
  rates: [], carrierLabel: { status: "NOT_STARTED" },
  readiness: { api: "READY", postgres: "READY", scanner: "READY", scale: "READY", printer: "READY", gateway: "READY", network: "READY" },
  completionGates: [], localPendingCount: 0, lastUpdatedAt: "2026-12-03T00:00:00Z", taskStatus: "CLAIMED",
}) as unknown as PackShipTask;
const props = () => ({ capturePolicyAuthority: { resolveIntentPolicy: vi.fn(async () => ({})) } as any, onTaskUpdate: vi.fn(),
  onRefresh: vi.fn(async () => undefined), onError: vi.fn(), onReconciliationChange: vi.fn(), onScanActivityChange: vi.fn() });

beforeEach(() => { nextPhase = "IDLE"; nextCameraOn = false; vi.stubEnv("VITE_SCANDIT_WORKFLOW_PACK_SHIP", "true"); });

describe("G6-CAM02 one camera control while the camera runs", () => {
  it.each(["CAMERA_REQUESTED", "PERMISSION_PENDING", "CAMERA_STARTING", "CAPTURING", "RECOVERING"])(
    "%s: only Stop Camera is offered", async (phase) => {
      nextPhase = phase; nextCameraOn = phase === "CAPTURING";
      render(<PackShipScannerPanel {...props()} task={task()} />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Stop Camera" })).toBeTruthy());
      expect(screen.queryByRole("button", { name: /Start \/ Continue Camera Scan|Scan Again/ })).toBeNull();
    });

  it.each(["IDLE", "STOPPED", "PAUSED", "READY", "CAMERA_ERROR"])("%s: Start / Continue Camera Scan is offered", async (phase) => {
    nextPhase = phase;
    render(<PackShipScannerPanel {...props()} task={task()} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Start / Continue Camera Scan" })).toBeTruthy());
  });
});

describe("G6-CAM01 the SDK camera-recovery overlay is not offered in the Pack/Ship viewport", () => {
  it("the viewport is marked and the stylesheet hides the SDK overlay inside it", async () => {
    render(<PackShipScannerPanel {...props()} task={task()} />);
    const viewport = await screen.findByLabelText("Barcode scanner camera viewport");
    expect(viewport.hasAttribute("data-tcds-scanner-viewport")).toBe(true);
    const css = readFileSync(resolve(__dirname, "../../src/styles/index.css"), "utf8");
    expect(css).toMatch(/\[data-tcds-scanner-viewport\]\s+\.scandit-camera-recovery\s*\{\s*display:\s*none\s*!important;?\s*\}/);
  });
});

describe("G6-CAM04 the CAPTURING card is readable", () => {
  const base = { provider: "test", permission: "GRANTED", cameraOn: true, captureEnabled: true, viewAttached: true, torchAvailable: false,
    torchOn: false, zoomAvailable: false, backgroundSuspended: false } as const;
  it.each(["CAPTURING", "READY", "CAMERA_ERROR"])("%s uses a solid background with white text, not a 10%% tint", (phase) => {
    const { container } = render(<ScannerStatus status={{ ...base, phase } as any} />);
    const card = container.querySelector("section")!;
    expect(card.className).toContain("text-white");
    expect(card.className).not.toMatch(/\/10\b|text-(emerald|rose)-100/);
  });
});

describe("G6-CAM04 the camera-permission message is readable", () => {
  it("'Waiting for browser camera permission' uses a solid background with white text", () => {
    const { container } = render(<ScannerPermissionGate permission="REQUESTING" />);
    const box = container.firstElementChild!;
    expect(box.textContent).toContain("Waiting for browser camera permission");
    expect(box.className).toContain("text-white");
    expect(box.className).not.toMatch(/\/10\b|text-amber-100/);
  });
});
