// G6-CAM-05: between the Start tap and the camera request the SDK loads its engine while the scanner still reports
// IDLE, so the tap looked ignored for up to ~15 s. The panel now says "Preparing camera…" and takes no second Start.
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@scandit/web-datacapture-core", async () =>
  (await import("../scanning-6.2b/support/scanditSdkFake")).createCoreModule());
vi.mock("@scandit/web-datacapture-barcode", async () =>
  (await import("../scanning-6.2b/support/scanditSdkFake")).createBarcodeModule());

const camera = vi.hoisted(() => ({ runtime: null as any }));
vi.mock("../../src/lib/scanning/runtime/scannerRuntimeRegistry", () => ({
  getScannerRuntime: () => camera.runtime,
  disposeScannerRuntime: async () => undefined,
}));

import { PackShipScannerPanel, PREPARING_CAMERA_TEXT } from "../../src/features/packShip/components/PackShipScannerPanel";
import { sdk } from "../scanning-6.2b/support/scanditSdkFake";
import { certifiedAuthority, createCameraRuntime, labelledTask } from "./support/packShipCameraHarness";

const START = "Start / Continue Camera Scan";
const preparing = () => screen.queryByText(PREPARING_CAMERA_TEXT);

/** The engine load: runtime.start waits until release() (or fails with fail()). */
function slowEngine() {
  const runtime = createCameraRuntime();
  const realStart = runtime.start.getMockImplementation()!;
  let release!: () => void; let fail!: (e: Error) => void;
  const gate = new Promise<void>((res, rej) => { release = res; fail = rej; });
  runtime.start = vi.fn(async (...args: unknown[]) => { await gate; return (realStart as (...a: unknown[]) => Promise<void>)(...args); });
  camera.runtime = runtime;
  return { runtime, release: () => act(async () => { release(); }), fail: (e: Error) => act(async () => { fail(e); }) };
}

function renderPanel(onError = vi.fn()) {
  render(
    <PackShipScannerPanel task={labelledTask("PRINTED")} capturePolicyAuthority={certifiedAuthority()}
      onTaskUpdate={vi.fn()} onRefresh={vi.fn(async () => undefined)} onError={onError} />,
  );
  return onError;
}

beforeEach(() => {
  sdk.reset();
  vi.stubEnv("VITE_SCANDIT_WORKFLOW_PACK_SHIP", "true");
});

describe("G6-CAM-05 Preparing camera", () => {
  it("not shown before Start", () => {
    slowEngine();
    renderPanel();
    expect(preparing()).toBeNull();
  });

  it("shown from the Start tap while the engine loads, as a status the screen reader announces", async () => {
    const e = slowEngine();
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: START }));
    expect(await screen.findByText(PREPARING_CAMERA_TEXT)).toBeTruthy();
    expect(preparing()!.getAttribute("role")).toBe("status");
    await e.release();
  });

  it("Start is disabled while preparing, and a second tap starts nothing more", async () => {
    const e = slowEngine();
    renderPanel();
    const start = screen.getByRole("button", { name: START });
    fireEvent.click(start);
    await screen.findByText(PREPARING_CAMERA_TEXT);
    expect((screen.getByRole("button", { name: START }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: START }));
    await waitFor(() => expect(e.runtime.start).toHaveBeenCalledTimes(1));
    await e.release();
    expect(e.runtime.start).toHaveBeenCalledTimes(1);
  });

  it("gone once the camera is running", async () => {
    const e = slowEngine();
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: START }));
    await screen.findByText(PREPARING_CAMERA_TEXT);
    await e.release();
    await screen.findByText("Scanner CAPTURING");
    expect(preparing()).toBeNull();
  });

  it("gone if the start fails, and Start can be tapped again", async () => {
    const e = slowEngine();
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: START }));
    await screen.findByText(PREPARING_CAMERA_TEXT);
    await e.fail(new Error("ENGINE_LOAD_FAILED"));
    await waitFor(() => expect(preparing()).toBeNull());
    expect(e.runtime.start).toHaveBeenCalledTimes(1);
    // the panel offers its existing restart button (here "Scan Again"), enabled
    const again = screen.getByRole("button", { name: /Start \/ Continue Camera Scan|Scan Again/ }) as HTMLButtonElement;
    expect(again.disabled).toBe(false);
  });
});
