import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBarcodeScanner } from "./useBarcodeScanner";
import type { BarcodeCaptureExecutionPolicy } from "../lib/scanning/capture/BarcodeCaptureCapability";
import type { WorkflowScanDecision } from "../lib/scanning/workflow/contracts/WorkflowScanDecision";
import type {
  ScannerControl,
  WorkflowScanCoordinator,
  WorkflowScanCoordinatorContext,
} from "../lib/scanning/workflow/coordinator/WorkflowScanCoordinator";
import { classifyWorkflowFailure } from "../lib/scanning/workflow/adapters/workflowFailure";

export interface UseWarehouseWorkflowScannerOptions {
  /**
   * Builds the coordinator around this hook's own scanner. The capture session belongs
   * to the hook that started it, so the coordinator must drive that same session.
   */
  createCoordinator: (scanner: ScannerControl) => WorkflowScanCoordinator;
  context: WorkflowScanCoordinatorContext;
  /** PWA hotfix: one observation dispatch until explicit next-step begin; defaults off. */
  singleFlightUntilRestart?: boolean;
}

export type WorkflowCaptureState =
  | "IDLE"
  | "CAPTURED"
  | "VALIDATING"
  | "WAREHOUSE_ACCEPTED"
  | "RECONCILING"
  | "BLOCKED";

function captureStateFor(decision: WorkflowScanDecision): WorkflowCaptureState {
  if (decision.outcome === "ACCEPTED") return "WAREHOUSE_ACCEPTED";
  if (decision.outcome === "RECONCILING") return "RECONCILING";
  return "BLOCKED";
}

function blockedBy(error: unknown): WorkflowScanDecision {
  const failure = classifyWorkflowFailure(error);
  return { outcome: "BLOCKED", reasonCode: failure.code, nextAction: "STOP_SCANNER", result: failure };
}

export function useWarehouseWorkflowScanner(
  options: UseWarehouseWorkflowScannerOptions,
) {
  const scanner = useBarcodeScanner();
  const scannerRef = useRef(scanner);
  scannerRef.current = scanner;

  const contextRef = useRef(options.context);
  contextRef.current = options.context;

  // OUT-01: the policy the camera was last started with, so the screen can show the area it reads.
  const [executionPolicy, setExecutionPolicy] = useState<BarcodeCaptureExecutionPolicy | null>(null);

  const control = useMemo<ScannerControl>(() => ({
    pause: () => scannerRef.current.pause(),
    resume: () => scannerRef.current.resume(),
    start: (startOptions) => {
      setExecutionPolicy(startOptions.executionPolicy);
      return scannerRef.current.start(startOptions);
    },
  }), []);

  const coordinatorRef = useRef<WorkflowScanCoordinator | null>(null);
  if (!coordinatorRef.current) coordinatorRef.current = options.createCoordinator(control);
  const coordinator = coordinatorRef.current;

  const [decision, setDecision] = useState<WorkflowScanDecision | null>(null);
  const [captureState, setCaptureState] = useState<WorkflowCaptureState>("IDLE");
  // Offered while a scan's outcome is unknown, whatever happened since: a different barcode
  // blocked behind it, a camera restart, or a retry attempted offline.
  const [retryAvailable, setRetryAvailable] = useState(false);
  const submittedObservation = useRef<string | null>(null);
  const singleFlightLocked = useRef(false);
  // HF-02 (Pack/Ship single-flight only): true from observation dispatch until its decision is settled.
  const dispatching = useRef(false);
  const singleFlight = useRef(options.singleFlightUntilRestart === true);
  singleFlight.current = options.singleFlightUntilRestart === true;

  // Every path settles into a decision. Whatever the coordinator throws, the screen is
  // never left on VALIDATING with the scanner paused.
  const settle = useCallback(async (run: () => Promise<WorkflowScanDecision>) => {
    let next: WorkflowScanDecision;
    try {
      next = await run();
    } catch (error) {
      next = blockedBy(error);
    }
    setDecision(next);
    setCaptureState(captureStateFor(next));
    setRetryAvailable(next.nextAction === "RECONCILE" || Boolean(coordinator.pendingObservation));
    dispatching.current = false;
    // HF-02: under single-flight a settled decision never re-arms capture by itself. The latch stays closed and
    // the panel stops the camera; RESUME_SAME_PROFILE is honoured by the operator's intentional Scan Again,
    // which restarts the same profile through begin(). Other workflows keep the certified automatic resume.
    if (next.nextAction === "RESUME_SAME_PROFILE" && !singleFlight.current) {
      await scannerRef.current.resume().catch(() => undefined);
    }
  }, [coordinator]);

  /** Resolves the capture policy and starts the camera. A refused policy is a decision. */
  const begin = useCallback(async () => {
    // HF-02: an intentional restart is refused while a dispatch is still settling or a scan's outcome is
    // unknown; that scan must be reconciled with its original operation identity first.
    if (singleFlight.current && (dispatching.current || coordinator.pendingObservation)) return;
    setDecision(null);
    setCaptureState("IDLE");
    // Opened before capture starts, so the first observation of the new session is not dropped.
    singleFlightLocked.current = false;
    try {
      await coordinator.begin(contextRef.current);
    } catch (error) {
      const next = blockedBy(error);
      setDecision(next);
      setCaptureState("BLOCKED");
    }
  }, [coordinator]);

  useEffect(() => {
    const observation = scanner.observation;
    if (!observation || submittedObservation.current === observation.observationId) return;
    if (options.singleFlightUntilRestart && singleFlightLocked.current) return;
    // Synchronous lock before the asynchronous coordinator dispatch.
    if (options.singleFlightUntilRestart) {
      singleFlightLocked.current = true;
      dispatching.current = true;
    }

    submittedObservation.current = observation.observationId;
    setCaptureState("VALIDATING");
    void settle(() => coordinator.onObservation(observation, contextRef.current));
  }, [scanner.observation, coordinator, settle, options.singleFlightUntilRestart]);

  // A retry always targets the scan whose outcome is unknown, not whatever was scanned last.
  const retry = useCallback(async () => {
    setCaptureState("RECONCILING");
    await settle(() => coordinator.retry(contextRef.current));
  }, [coordinator, settle]);

  return { ...scanner, decision, captureState, retryAvailable, executionPolicy, begin, retry };
}
