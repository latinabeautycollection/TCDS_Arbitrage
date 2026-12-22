// OUT-01: each Pack/Ship step reads its own part of the picture. The panel must show that part and the step's hint.
import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@scandit/web-datacapture-core", async () =>
  (await import("../scanning-6.2b/support/scanditSdkFake")).createCoreModule());
vi.mock("@scandit/web-datacapture-barcode", async () =>
  (await import("../scanning-6.2b/support/scanditSdkFake")).createBarcodeModule());

const camera = vi.hoisted(() => ({ runtime: null as unknown }));
vi.mock("../../src/lib/scanning/runtime/scannerRuntimeRegistry", () => ({
  getScannerRuntime: () => camera.runtime,
  disposeScannerRuntime: async () => undefined,
}));

import { PackShipScannerPanel } from "../../src/features/packShip/components/PackShipScannerPanel";
import { sdk } from "../scanning-6.2b/support/scanditSdkFake";
import { certifiedAuthority, createCameraRuntime, labelledTask } from "./support/packShipCameraHarness";

const START = "Start / Continue Camera Scan";

function renderStep(status: "PRINTED" | "SCAN_VERIFIED", configuration?: Record<string, unknown>) {
  return render(
    <PackShipScannerPanel
      task={labelledTask(status)}
      capturePolicyAuthority={certifiedAuthority(configuration)}
      onTaskUpdate={vi.fn()}
      onRefresh={vi.fn(async () => undefined)}
      onError={vi.fn()}
    />,
  );
}

async function startCamera() {
  fireEvent.click(screen.getByRole("button", { name: START }));
  await screen.findByText("Scanner CAPTURING");
}

const frame = () => document.querySelector<HTMLElement>("[data-scan-area]");

/** The area the SDK view was told to read, in percent of the viewport. */
function decodedArea() {
  const margins = sdk.views[sdk.views.length - 1]!.scanAreaMargins as Record<"left" | "right" | "top" | "bottom", { value: number }>;
  return {
    width: 100 * (1 - margins.left.value - margins.right.value),
    height: 100 * (1 - margins.top.value - margins.bottom.value),
  };
}

beforeEach(() => {
  sdk.reset();
  camera.runtime = createCameraRuntime();
  vi.stubEnv("VITE_SCANDIT_WORKFLOW_PACK_SHIP", "true");
});

describe("OUT-01 Pack/Ship scan area", () => {
  it.each([
    ["outbound location", "SCAN_VERIFIED", 60, 30],
    ["tracking label", "PRINTED", 82, 46],
  ] as const)("draws the area the camera reads for the %s step", async (_step, status, width, height) => {
    renderStep(status);
    await startCamera();

    expect(parseFloat(frame()!.style.width)).toBeCloseTo(width);
    expect(parseFloat(frame()!.style.height)).toBeCloseTo(height);
    expect(decodedArea().width).toBeCloseTo(width);
    expect(decodedArea().height).toBeCloseTo(height);
  });

  it("follows a scan area configured in Warehouse Control", async () => {
    renderStep("SCAN_VERIFIED", {
      scanditWeb: { scanArea: { widthFraction: 0.8, heightFraction: 0.4 } },
    });
    await startCamera();

    expect(parseFloat(frame()!.style.width)).toBeCloseTo(80);
    expect(parseFloat(frame()!.style.height)).toBeCloseTo(40);
    expect(decodedArea().width).toBeCloseTo(80);
  });

  it("draws no area while the camera is off", async () => {
    renderStep("SCAN_VERIFIED");
    expect(frame()).toBeNull();

    await startCamera();
    fireEvent.click(screen.getByRole("button", { name: "Stop Camera" }));
    await waitFor(() => expect(screen.getByText("Scanner STOPPED")).toBeTruthy());

    expect(frame()).toBeNull();
  });

  it.each([
    ["SCAN_VERIFIED", "Center one outbound location label in the scan area."],
    ["PRINTED", "Center one tracking barcode in the scan area."],
  ] as const)("shows the step's own hint (%s)", (status, hint) => {
    renderStep(status);

    expect(screen.getByLabelText("Barcode scanner camera viewport").textContent).toContain(hint);
    expect(screen.queryByText(/Scan-area guidance follows/)).toBeNull();
  });
});
