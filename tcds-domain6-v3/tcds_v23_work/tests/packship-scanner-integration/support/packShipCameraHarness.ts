import { vi } from "vitest";
import type { PackShipTask } from "../../../src/features/packShip/types/packShipTypes";
import { ScanditBarcodeCaptureController } from "../../../src/lib/scanning/providers/scandit/ScanditBarcodeCaptureController";
import { CertifiedCapturePolicyAuthority } from "../../../src/lib/scanning/workflow/policy/CapturePolicyAuthority";
import { decodeWarehouseControlCaptureSnapshot } from "../../../src/features/packShip/scanning/warehouseControlCaptureSnapshotSource";
import { sdk } from "../../scanning-6.2b/support/scanditSdkFake";

/** The shipped capture controller on the fake SDK, behind the runtime interface the scanner hook uses. */
export function createCameraRuntime() {
  const context = sdk.createContext();
  const controller = new ScanditBarcodeCaptureController(() => context as never);
  const ready = {
    phase: "READY", ready: true, degraded: false, blocked: false, blockingReason: "NONE",
    provider: "scandit", lastChangedAt: "2026-12-22T00:00:00Z",
  };

  return {
    providerId: "scandit",
    initialize: async () => undefined,
    dispose: async () => undefined,
    getStatus: () => ready,
    getCapabilities: () => ({}),
    getMetadata: () => ({
      providerId: "scandit", providerName: "Scandit Data Capture SDK", providerVersion: "8.5.3",
      runtimeAssetVersion: "8.5.3", implementationVersion: "6.2B.1", capabilities: ["RUNTIME", "BARCODE_CAPTURE"],
    }),
    subscribe: () => () => undefined,
    getCaptureStatus: () => controller.getStatus(),
    subscribeToCaptureStatus: controller.subscribeToStatus.bind(controller),
    subscribeToScans: controller.subscribeToScans.bind(controller),
    start: vi.fn(controller.start.bind(controller)),
    stop: controller.stop.bind(controller),
    pause: controller.pause.bind(controller),
    resume: controller.resume.bind(controller),
    suspendForBackground: controller.suspendForBackground.bind(controller),
    resumeFromBackground: controller.resumeFromBackground.bind(controller),
    setTorch: controller.setTorch.bind(controller),
  };
}

/** The certified 6.2C policy, fed by a Warehouse Control snapshot with this scanner configuration. */
export function certifiedAuthority(configuration: Record<string, unknown> = {}) {
  const snapshot = decodeWarehouseControlCaptureSnapshot({
    scanner_profile: {
      asset_id: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11", scanner_mode: "CAMERA", supported_symbologies: ["CODE128", "QR"],
      auto_scan_enabled: true, continuous_scan_enabled: false, aim_mode: "STANDARD", illumination_enabled: true,
      beep_enabled: false, vibration_enabled: false, duplicate_suppression_ms: 750, configuration,
      updated_at: "2026-12-22T00:00:00Z",
    },
    symbologies: [
      { symbology_code: "CODE128", enabled: true, supports_check_digit: false },
      { symbology_code: "QR", enabled: true, supports_check_digit: false },
    ],
  });
  return new CertifiedCapturePolicyAuthority({ load: async () => snapshot });
}

/** A packed and sealed task whose carrier label has this status. */
export function labelledTask(status: "PRINTED" | "SCAN_VERIFIED"): PackShipTask {
  return {
    taskId: "T1", taskNumber: "PACK-1", orderId: "O1", orderNumber: "ORDER-1", shipmentId: "S1", facilityCode: "LV2TEST",
    stationCode: "PACK-01", employeeName: "Operator", claimExpiresAt: "2026-12-22T12:00:00Z", rowVersion: 7, stage: "LABEL",
    sourceBarcode: "PACK-STAGE-1", sourceVerified: true,
    items: [{ itemId: "I1", internalBarcode: "TCDS-I1", title: "Item", quantity: 1, verified: true }],
    packageBarcode: "PKG-1", itemLabelStatus: "VERIFIED",
    measurement: { source: "MEASURED", stable: true, weightLb: 1, lengthIn: 1, widthIn: 1, heightIn: 1 },
    evidence: { required: 0, accepted: 0, pending: 0, rejected: 0, integrityVerified: true }, sealed: true,
    address: { status: "VALIDATED" },
    protection: { declaredValue: 100, insuranceRequired: false, deliveryConfirmationRequired: false, signatureRequired: false,
      restrictedDeliveryRequired: false, routing: "AUTO_APPROVE", reasons: [] },
    rates: [], carrierLabel: { status, trackingNumber: "1Z999", printJobId: "PJ1" },
    readiness: { api: "READY", postgres: "READY", scanner: "READY", scale: "READY", printer: "READY", gateway: "READY", network: "READY" },
    completionGates: [], localPendingCount: 0, lastUpdatedAt: "2026-12-22T00:00:00Z", taskStatus: "CLAIMED",
  } as unknown as PackShipTask;
}
