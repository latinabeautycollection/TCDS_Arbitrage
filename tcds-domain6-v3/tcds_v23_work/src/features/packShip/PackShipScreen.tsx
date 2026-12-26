import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Box, Camera, PackageCheck, RefreshCw, Scale, Truck } from 'lucide-react';
import { AppHeader } from '../../components/AppHeader';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ScreenCard } from '../../components/ScreenCard';
import { PackShipApiError, packShipApi } from './services/packShipApi';
import type { PackShipTask, RateOption } from './types/packShipTypes';
import type { PackShipDisplayEvidence } from './types/packShipDisplayEvidenceTypes';
import type { PackShipMessage } from './types/packShipMessages';
import { resolvePackShipMessage } from './messages/packShipMessageCatalog';
import { CompletionGateCard } from './components/CompletionGateCard';
import { IdentityCards } from './components/IdentityCards';
import { ProgressRail } from './components/ProgressRail';
import { ReadinessGrid } from './components/ReadinessGrid';
import { WorkflowMessageBanner } from './components/WorkflowMessageBanner';
import { InlineFieldGuidance } from './components/InlineFieldGuidance';
import { GuidanceCard } from './components/GuidanceCard';
import { MessageDetailSheet } from './components/MessageDetailSheet';
import { PackShipToast } from './components/PackShipToast';
import { ClaimTaskCard, MeasurementForm, PackagingSelector, SealPackageCard, type ControlSubmit } from './components/PackShipControls';
import { bindPackShipManualOperation } from './scanning/packShipManualOperation';
import { selectPackShipTaskSnapshot } from './scanning/packShipTaskSnapshot';
import { isUncertainPackShipError, type PackShipActionOutcome, type PendingPackShipRetry } from './scanning/packShipRetry';
import { contentsStepGuidance, labelStepGuidance, PAIRABLE_LABEL_STATUSES } from './controls/packShipStepGuidance';
import { isActionablePackShipRefusal, isSupersededPairRefusal, pairRefusalGuidance, rememberPackShipRefusal, type LastPackShipRefusal } from './messages/packShipRefusalMemory';
import { LastRefusalCard } from './components/LastRefusalCard';
import type { CapturePolicyAuthority } from '../../lib/scanning/workflow/policy/CapturePolicyAuthority';

/** HF-01: codes meaning the session, claim or access is gone; always surfaced, even from a background re-read. */
const AUTHORITY_LOSS_CODES = new Set(['SESSION_EXPIRED', 'PACKSHIP_TASK_CLAIMED_BY_OTHER', 'PACKSHIP_CLAIM_REQUIRED',
  'PACKSHIP_ACTOR_NOT_ALLOWED', 'PACKSHIP_STATION_MISMATCH', 'PACKSHIP_TASK_NOT_FOUND']);

type ToastState = { title: string; detail?: string } | null;

const PACK_SHIP_CAMERA_ENABLED = import.meta.env.VITE_SCANDIT_WORKFLOW_PACK_SHIP === 'true';
const LazyPackShipScannerPanel = lazy(async () => ({
  default: (await import('./components/PackShipScannerPanel')).PackShipScannerPanel,
}));

export interface PackShipScreenProps {
  /** Injected by the approved Warehouse Control / 6.2C integration. */
  capturePolicyAuthority?: CapturePolicyAuthority;
}

export function PackShipScreen({ capturePolicyAuthority }: PackShipScreenProps = {}) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const taskId = params.get('taskId') || '';
  const [task, setTask] = useState<PackShipTask | null>(null);
  const [displayEvidence,setDisplayEvidence] = useState<PackShipDisplayEvidence|null>(null);
  const [displayEvidenceError,setDisplayEvidenceError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<PackShipMessage | null>(null);
  const [detailMessage, setDetailMessage] = useState<PackShipMessage | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [scanValue, setScanValue] = useState('');
  const [trackingScan, setTrackingScan] = useState('');
  const [packageScan, setPackageScan] = useState('');
  const [outboundScan, setOutboundScan] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const [scannerReconciling, setScannerReconciling] = useState(false);
  // HF-01: a camera scan is captured / validating / reconciling (wider than scannerReconciling).
  const [scanActive, setScanActive] = useState(false);
  // HF-01: authority known to be lost locally; protected actions are disabled at once, before any re-read.
  const [sessionLost, setSessionLost] = useState(false);
  // The held-claim expiry whose local countdown has run out (see claimLapsed).
  const [lapsedClaimAt, setLapsedClaimAt] = useState<string | null>(null);
  const [pendingRetry, setPendingRetry] = useState<PendingPackShipRetry | null>(null);
  const currentTaskId = useRef(taskId);
  const packageInputRef = useRef<HTMLInputElement>(null);
  const scanInputRef = useRef<HTMLInputElement>(null);
  // The last entry the server refused, shown under its field once the field is cleared for the next scan.
  const [refusedEntry, setRefusedEntry] = useState<{ field: 'scan' | 'pair' | 'outbound'; text: string } | null>(null);
  // G6-HF03: the last business refusal, kept apart from `message` (which network warnings and re-reads reuse).
  const [lastRefusal, setLastRefusal] = useState<LastPackShipRefusal | null>(null);
  const bannerRef = useRef<HTMLDivElement>(null);
  currentTaskId.current = taskId;

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, []);

  const showApiError = useCallback((error: unknown) => {
    const apiError = error instanceof PackShipApiError ? error : new PackShipApiError('UNKNOWN_ERROR');
    const resolved = resolvePackShipMessage(apiError.code, apiError.supportReference, apiError.messageOverride, apiError.requestId);
    if (apiError.code === 'SESSION_EXPIRED') setSessionLost(true);
    setMessage(resolved);
    setLastRefusal((previous) => rememberPackShipRefusal(previous, currentTaskId.current, resolved));
    if (resolved.presentation === 'SHEET') setDetailMessage(resolved);
  }, []);

  /** Every authoritative task snapshot enters React state through this monotonic gate. */
  const applyTaskSnapshot = useCallback((incoming: PackShipTask) => {
    const expectedTaskId = currentTaskId.current;
    if (!expectedTaskId || incoming.taskId !== expectedTaskId) {
      throw new PackShipApiError('CROSS_TASK_RESPONSE_BLOCKED');
    }
    setTask((current) => {
      const selected = selectPackShipTaskSnapshot(current, incoming, expectedTaskId);
      return selected.accepted ? selected.task : current;
    });
    // An authoritative answer for this task proves the session is live again.
    setSessionLost(false);
  }, []);

  const load = useCallback(async () => {
    if (!taskId) { setMessage(resolvePackShipMessage('UNKNOWN_ERROR', undefined, { title:'Packing task required', explanation:'A valid packing-task handoff was not supplied.', nextAction:'Return to the packing queue and open an assigned task.', primaryActionLabel:'Return to Dashboard' })); setLoading(false); return; }
    setLoading(true); setMessage(null);
    try { applyTaskSnapshot(await packShipApi.getTask(taskId)); }
    catch (error) { showApiError(error); }
    finally { setLoading(false); }
  }, [applyTaskSnapshot, showApiError, taskId]);

  useEffect(() => {
    setPendingRetry(null);
    setScannerReconciling(false);
    setScanActive(false);
    setSessionLost(false);
    setTask(null);
    setScanValue('');
    setTrackingScan('');
    setPackageScan('');
    setOutboundScan('');
    setRefusedEntry(null);
    setLastRefusal(null);
  }, [taskId]);
  useEffect(() => { void load(); }, [load]);
  // HF-01: background synchronisation, separate from the initial load. It never shows the loading skeleton
  // (which would unmount the camera) and never clears the banner. A newer read always wins: an older response
  // is dropped here, and every snapshot still passes the monotonic row-version gate in applyTaskSnapshot.
  const syncSeq = useRef(0);
  const deferredSync = useRef(false);
  const syncGate = useRef({ busy: false, scan: false, reconciling: false, pending: false });
  syncGate.current = { busy, scan: scanActive, reconciling: scannerReconciling, pending: pendingRetry !== null };
  const syncTask = useCallback(async (mode: 'background' | 'user' | 'workflow') => {
    if (!taskId) return;
    const seq = ++syncSeq.current;
    try {
      const incoming = await packShipApi.getTask(taskId);
      if (seq !== syncSeq.current || currentTaskId.current !== taskId) return;
      applyTaskSnapshot(incoming);
      if (mode === 'user') setMessage(null);
    } catch (error) {
      if (seq !== syncSeq.current || currentTaskId.current !== taskId) return;
      const code = error instanceof PackShipApiError ? error.code : 'UNKNOWN_ERROR';
      // A background read that fails for an ordinary reason keeps the visible refusal/error; loss of
      // session, claim or access is always shown, because it changes what the operator may do.
      if (mode !== 'background' || AUTHORITY_LOSS_CODES.has(code)) showApiError(error);
    }
  }, [applyTaskSnapshot, showApiError, taskId]);
  /** Ordinary refresh (foreground, reconnect, claim expiry): deferred while any operation is in flight. */
  const requestBackgroundSync = useCallback(() => {
    const g = syncGate.current;
    if (!navigator.onLine || g.busy || g.scan || g.reconciling || g.pending) { deferredSync.current = true; return; }
    deferredSync.current = false;
    void syncTask('background');
  }, [syncTask]);
  // The deferred refresh runs as soon as the active operation settles.
  useEffect(() => {
    if (deferredSync.current && online && !busy && !scanActive && !scannerReconciling && !pendingRetry) requestBackgroundSync();
  }, [online, busy, scanActive, scannerReconciling, pendingRetry, requestBackgroundSync]);
  // Refresh provenance when the authoritative task advances; never fabricate scale evidence.
  useEffect(() => {
    if (!taskId || task?.taskId!==taskId) {setDisplayEvidence(null);return;}
    let active=true;
    setDisplayEvidence(null);setDisplayEvidenceError(false);
    void packShipApi.getDisplayEvidence(taskId).then(v=>{
      if(active && v.taskId===taskId && v.taskRowVersion===task.rowVersion &&
        v.contractVersion==='packship.display.v1.1')setDisplayEvidence(v);
    }).catch(()=>{if(active){setDisplayEvidence(null);setDisplayEvidenceError(true);}});
    return ()=>{active=false;};
  }, [taskId,task?.rowVersion,task?.taskId]);
  // Re-read authoritative task state after reconnect, foreground, and claim expiry.
  useEffect(() => {
    if (!taskId) return;
    const refresh = () => { if (document.visibilityState === 'visible') requestBackgroundSync(); };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.removeEventListener('online', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [taskId, requestBackgroundSync]);
  // HF-01 item 6: when this session's claim expires, protected actions are disabled at that moment, even if the
  // re-read has to wait for an in-flight operation. Only a new authoritative snapshot re-enables them.
  // The server's own `expired` flag always wins. The local countdown is armed only when the expiry is still in the
  // future by this device's clock, so a phone whose clock runs ahead never locks out a claim the server holds.
  const heldClaimExpiresAt = task?.claim?.heldBySession ? task.claim.expiresAt : null;
  useEffect(() => {
    if (!heldClaimExpiresAt) return;
    const ms = Date.parse(heldClaimExpiresAt) - Date.now();
    if (!Number.isFinite(ms) || ms <= 0) return;
    const id = window.setTimeout(() => { setLapsedClaimAt(heldClaimExpiresAt); requestBackgroundSync(); }, Math.min(ms + 250, 2147483647));
    return () => window.clearTimeout(id);
  }, [heldClaimExpiresAt, requestBackgroundSync]);
  const claimLapsed = !!task?.claim?.heldBySession
    && (task.claim.expired || (heldClaimExpiresAt !== null && lapsedClaimAt === heldClaimExpiresAt));
  useEffect(() => { if (!toast) return; const id = window.setTimeout(() => setToast(null), 4000); return () => window.clearTimeout(id); }, [toast]);
  // An action's result banner sits at the top of the page. Bring it into view, so a refusal of a
  // button far down the page is seen rather than looking as if nothing happened.
  useEffect(() => {
    if (message?.presentation === 'BANNER') bannerRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }, [message]);

  const mutate = async (
    operation: () => Promise<PackShipTask>,
    successTitle: string,
    successDetail?: string,
    retainForUncertainRetry = false,
    onSettled?: (outcome: PackShipActionOutcome) => void,
  ): Promise<PackShipActionOutcome> => {
    setBusy(true); setMessage(null);
    let outcome: PackShipActionOutcome;
    try {
      applyTaskSnapshot(await operation());
      setPendingRetry(null);
      setLastRefusal(null); // a later accepted action supersedes the refusal
      setToast({ title: successTitle, detail: successDetail });
      outcome = 'ok';
    }
    catch (error) {
      if (retainForUncertainRetry && isUncertainPackShipError(error)) {
        setPendingRetry({ run: operation, successTitle, successDetail, onSettled });
        outcome = 'uncertain';
      } else {
        setPendingRetry(null);
        outcome = 'refused';
      }
      showApiError(error);
    }
    finally { setBusy(false); }
    onSettled?.(outcome);
    return outcome;
  };

  // Pack/Ship business controls: one operation identity per tap, retried as the same operation when uncertain.
  const submitControl: ControlSubmit = (submit, successTitle, successDetail, onSettled) => {
    const bound = bindPackShipManualOperation(submit);
    void mutate(bound.run, successTitle, successDetail, true, onSettled);
  };

  const retryPending = () => {
    if (pendingRetry) {
      void mutate(pendingRetry.run, pendingRetry.successTitle, pendingRetry.successDetail, true, pendingRetry.onSettled);
    } else {
      void syncTask('user');
    }
  };
  const selectedRate = useMemo(() => task?.rates.find((r) => r.quoteId === task.selectedQuoteId), [task]);
  const interactionLocked = busy || scannerReconciling;
  // Claiming stays possible after a claim lapses (that is how it is renewed); every other protected action
  // waits for the session and claim to be confirmed again by the server.
  const claimControlLocked = interactionLocked || sessionLost;
  const protectedLocked = interactionLocked || sessionLost || claimLapsed;
  const outboundConnectivityReady = task
    ? task.readiness.api === 'READY' && task.readiness.postgres === 'READY' && task.readiness.network === 'READY'
    : false;
  const canStage = task?.carrierLabel.status === 'SCAN_VERIFIED' && task.completionGates.every((g) => !g.blocking || g.state === 'PASS');
  const shipmentId = task?.shipmentId || '';
  const inline = (field: PackShipMessage['field']) => message?.presentation === 'INLINE' && message.field === field ? message : null;
  // G6-D02: a label-pair refusal the server has since superseded (pair SCAN_VERIFIED) is no longer shown.
  const liveMessage = message && isSupersededPairRefusal(message, task?.carrierLabel.status) ? null : message;
  const rawBanner = liveMessage?.presentation === 'BANNER' ? liveMessage : task?.operationalMessages?.find((m) => m.presentation === 'BANNER' && m.blocking) || null;
  const banner = rawBanner ? pairRefusalGuidance(rawBanner, task?.carrierLabel.status) : null;
  // Shown once the refusal is no longer the screen's current message, e.g. after an offline warning or a reconnect re-read.
  const shownLastRefusal = lastRefusal && lastRefusal.taskId === taskId && message !== lastRefusal.message
    && !isSupersededPairRefusal(lastRefusal.message, task?.carrierLabel.status)
    ? { ...lastRefusal, message: pairRefusalGuidance(lastRefusal.message, task?.carrierLabel.status) } : null;

  // The panel reports only accepted scans here; an accepted scan supersedes the last refusal.
  // G6-D02: it also clears a business refusal still in the banner, as an accepted typed action does (mutate);
  // network, session and claim messages stay until their own state changes.
  const acceptScannerSnapshot = useCallback((next: PackShipTask) => {
    applyTaskSnapshot(next);
    setLastRefusal(null);
    setMessage((current) => (current && isActionablePackShipRefusal(current) ? null : current));
  }, [applyTaskSnapshot]);

  const handlePrimary = () => {
    if (!message) return;
    if (message.code === 'SESSION_EXPIRED') navigate('/', { state: { from: `/pack-ship?taskId=${encodeURIComponent(taskId)}` } });
    else if (message.code === 'PACK_EVIDENCE_MISSING') navigate(`/photos?mode=PACKING_EVIDENCE&taskId=${encodeURIComponent(taskId)}`);
    else retryPending();
  };

  if (loading) return <><AppHeader title="Pack & Ship" subtitle="Loading packing custody…"/><div className="mx-auto max-w-md p-4"><div className="skeleton h-80 rounded-[2rem]"/></div></>;
  if (!task) return <><AppHeader title="Pack & Ship" subtitle="Packing custody unavailable"/><div className="mx-auto max-w-md p-4"><ScreenCard><AlertTriangle className="text-tcds-red"/><h2 className="mt-3 font-display text-xl font-black">Packing task required</h2><p className="mt-2 text-sm text-tcds-muted">Return to the packing queue and open an assigned task.</p><PrimaryButton onClick={() => navigate('/dashboard')}>Return to Dashboard</PrimaryButton></ScreenCard></div></>;

  // Manual and HID scan entry. Each field sits in a form, so the phone's Go key and a scanner that
  // sends Enter submit it. Enter does not check a button's disabled state, so each handler repeats
  // its button's conditions.
  // Once the source and every item are verified, the box choice below replaces the placeholder.
  const contentsVerified = task.sourceVerified && task.items.every((item) => item.verified);
  // A field is open only while its step can be done; a closed field and its button are inactive.
  const scanOpen = !contentsVerified && task.taskStatus !== 'OUTBOUND_STAGED';
  const pairOpen = task.taskStatus !== 'OUTBOUND_STAGED' && !!shipmentId && PAIRABLE_LABEL_STATUSES.has(task.carrierLabel.status);
  const staged = task.taskStatus === 'OUTBOUND_STAGED';
  const outboundOpen = !!shipmentId && canStage && outboundConnectivityReady && !staged;
  const scanEntry = scanValue.trim(); const trackingEntry = trackingScan.trim(); const packageEntry = packageScan.trim(); const outboundEntry = outboundScan.trim();
  const clearRefused = (field: 'scan' | 'pair' | 'outbound') => setRefusedEntry((r) => (r?.field === field ? null : r));
  // Once the server has answered, the field is emptied (a scanner types the next barcode after what is in the field,
  // and an emptied field turns its Submit inactive). A refused entry stays visible under the field. A timed-out
  // attempt keeps the field until its retry ends. Only the text that was sent is removed, never newer typing.
  const submitScan = () => {
    if (!scanOpen || !scanEntry || protectedLocked || !online) return;
    const sent = scanValue; const barcode = scanEntry; const taskIdSnapshot = task.taskId; const rowVersion = task.rowVersion; const sourceVerified = task.sourceVerified;
    const bound = bindPackShipManualOperation((operation) => sourceVerified ? packShipApi.scanItem(taskIdSnapshot, barcode, rowVersion, operation) : packShipApi.scanSource(taskIdSnapshot, barcode, rowVersion, operation));
    setRefusedEntry(null);
    void mutate(bound.run, sourceVerified ? 'Item verified' : 'Packing custody confirmed', undefined, true, (outcome) => {
      if (outcome === 'uncertain') return;
      setScanValue((v) => (v === sent ? '' : v));
      if (outcome === 'refused') setRefusedEntry({ field: 'scan', text: barcode });
      else scanInputRef.current?.focus(); // ready for the next item
    });
  };
  const submitLabelPair = () => {
    if (!pairOpen || !trackingEntry || !packageEntry || protectedLocked || !online) return;
    const shipment = shipmentId; const sentTracking = trackingScan; const sentPackage = packageScan; const tracking = trackingEntry; const packageBarcode = packageEntry;
    const bound = bindPackShipManualOperation((operation) => packShipApi.verifyLabel(shipment, tracking, packageBarcode, operation));
    setRefusedEntry(null);
    void mutate(bound.run, 'Package and tracking verified', undefined, true, (outcome) => {
      if (outcome === 'uncertain') return;
      setTrackingScan((v) => (v === sentTracking ? '' : v));
      setPackageScan((v) => (v === sentPackage ? '' : v));
      if (outcome === 'refused') setRefusedEntry({ field: 'pair', text: `${tracking} + ${packageBarcode}` });
    });
  };
  const submitOutbound = () => {
    if (!outboundOpen || !outboundEntry || protectedLocked || !online) return;
    const shipment = shipmentId; const sent = outboundScan; const location = outboundEntry;
    const bound = bindPackShipManualOperation((operation) => packShipApi.stageOutbound(shipment, location, operation));
    setRefusedEntry(null);
    void mutate(bound.run, 'Package staged for carrier handoff', undefined, true, (outcome) => {
      if (outcome === 'uncertain') return;
      setOutboundScan((v) => (v === sent ? '' : v));
      if (outcome === 'refused') setRefusedEntry({ field: 'outbound', text: location });
    });
  };
  const refusedNote = (field: 'scan' | 'pair' | 'outbound') => refusedEntry?.field === field
    ? <p role="status" className="mt-2 text-xs font-semibold text-tcds-red">Not accepted: <span className="font-mono break-all">{refusedEntry.text}</span></p>
    : null;
  const contentsGuide = contentsStepGuidance(task.sourceVerified, contentsVerified);
  const labelGuide = labelStepGuidance(task.carrierLabel.status);
  const fieldClass = 'min-h-14 rounded-2xl border border-tcds-line px-4 text-base disabled:cursor-not-allowed disabled:bg-tcds-surface disabled:text-tcds-muted';
  const submitClass = 'disabled:cursor-not-allowed disabled:bg-neutral-300';

  return <><AppHeader title="Pack & Ship" subtitle="Packing custody → shipping authorization" />
    {toast && <PackShipToast title={toast.title} detail={toast.detail} onDismiss={() => setToast(null)}/>} 
    <div aria-live="assertive" className="sr-only">{liveMessage?.announce}</div>
    <div className="mx-auto max-w-md space-y-4 p-4 pb-28">
      {!online && <WorkflowMessageBanner message={resolvePackShipMessage('NETWORK_ERROR', undefined, { title:'Offline — carrier and shipment actions are blocked', explanation:'Downloaded instructions remain visible, but task state and carrier information may be stale.', nextAction:'Reconnect before confirming contents, sealing, purchasing a label, printing, or staging the package.' })} onPrimary={() => void syncTask('user')} onDetails={() => setDetailMessage(resolvePackShipMessage('NETWORK_ERROR'))}/>} 
      {banner && <div ref={bannerRef}><WorkflowMessageBanner message={banner} onPrimary={handlePrimary} onSecondary={() => setDetailMessage(banner)} onDetails={() => setDetailMessage(banner)}/></div>} 
      {shownLastRefusal && <LastRefusalCard refusal={shownLastRefusal} onDismiss={() => setLastRefusal(null)}/>}

      <ScreenCard>
        <div className="flex items-start justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[.2em] text-tcds-gold">Packing Task</p><h2 className="font-display text-xl font-black text-tcds-ink">{task.taskNumber}</h2><p className="text-sm text-tcds-muted">Order {task.orderNumber} · Station {task.stationCode === 'UNASSIGNED' ? 'Not assigned' : task.stationCode}</p></div><button disabled={busy || scanActive || scannerReconciling} onClick={() => void syncTask('user')} className="tcds-focus rounded-xl border border-tcds-line p-2 disabled:opacity-50" aria-label="Refresh packing task"><RefreshCw size={18}/></button></div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-xs"><Metric label="Employee" value={task.employeeName}/><Metric label="Carrier cutoff" value={formatCarrierCutoff(task.carrierCutoffAt)}/></div>
        <div className="mt-4"><ReadinessGrid readiness={task.readiness}/></div>
      </ScreenCard>

      <ProgressRail stage={task.stage}/><IdentityCards task={task}/>
      <ClaimTaskCard task={task} disabled={claimControlLocked || !online} onSubmit={submitControl}/>
      {claimLapsed && <p role="status" className="rounded-xl bg-red-50 p-3 text-sm font-semibold">Your claim on this task has expired. Actions are paused until the task is claimed again.</p>}

      {PACK_SHIP_CAMERA_ENABLED && capturePolicyAuthority ? (
        <Suspense fallback={<ScreenCard><p className="text-sm font-black">Loading governed camera scanner…</p></ScreenCard>}>
          <LazyPackShipScannerPanel
            task={task}
            capturePolicyAuthority={capturePolicyAuthority}
            disabled={protectedLocked || !online}
            onTaskUpdate={acceptScannerSnapshot}
            onRefresh={() => syncTask('workflow')}
            onError={showApiError}
            onReconciliationChange={setScannerReconciling}
            onScanActivityChange={setScanActive}
          />
        </Suspense>
      ) : (
        <ScreenCard>
          <p className="text-xs font-black uppercase tracking-[.14em] text-tcds-muted">Scandit Camera</p>
          <p className="mt-1 font-black text-tcds-ink">{PACK_SHIP_CAMERA_ENABLED ? 'Scanner policy authority unavailable' : 'Camera scanning disabled for this release'}</p>
          <p className="mt-1 text-xs text-tcds-muted">Manual/HID Pack & Ship remains available and uses the same authoritative backend writers.</p>
        </ScreenCard>
      )}

      <section id="stage-contents"><ScreenCard>
        <h3 className="font-display text-lg font-black">Exact Contents Verification</h3>
        <GuidanceCard what={contentsGuide.what} why="This proves the correct picked custody and exact serialized contents are at this station." next={contentsGuide.next}/>
        <div className="mt-3 rounded-2xl bg-tcds-black p-4 text-white"><p className="text-xs font-black uppercase tracking-[.16em] text-tcds-gold">Expected contents</p><p className="mt-1 text-3xl font-black">{task.items.filter((i) => i.verified).length} / {task.items.length}</p><p className="mt-2 text-sm text-white/60">Exact TCDS unit identities only. Matching SKU/model substitution is blocked; serial/IMEI/MAC verification remains a separate authoritative check where required.</p></div>
        <div className="mt-3 space-y-2">{task.items.map((item) => <div key={item.itemId} className="rounded-2xl border border-tcds-line p-3"><div className="flex justify-between gap-3"><div><p className="font-black">{item.title}</p><p className="text-xs text-tcds-muted">{item.internalBarcode}{item.serialEnding ? ` · …${item.serialEnding}` : ''}</p></div><span className={`text-xs font-black ${item.verified ? 'text-tcds-green' : 'text-tcds-warning'}`}>{item.verified ? 'VERIFIED' : 'PENDING'}</span></div></div>)}</div>
        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); submitScan(); }}><input ref={scanInputRef} aria-label="Scan tote or item barcode" enterKeyHint="go" maxLength={256} autoComplete="off" spellCheck={false} disabled={!scanOpen} value={scanValue} onChange={(e) => { setScanValue(e.target.value); clearRefused('scan'); }} className={`${fieldClass} min-w-0 flex-1`} placeholder={!scanOpen ? 'All contents verified' : task.sourceVerified ? 'Scan exact TCDS item' : 'Scan tote or pack stage'}/><button type="submit" aria-label="Submit scan" disabled={!scanOpen || !scanEntry || protectedLocked || !online} className={`flex items-center rounded-2xl bg-tcds-black px-4 text-white ${submitClass}`}><ArrowRight size={18}/><span className="ml-1 text-sm font-black">Submit</span></button></form>{refusedNote('scan')}<InlineFieldGuidance message={inline('scan')}/>
      </ScreenCard></section>

      <section id="stage-packaging"><ScreenCard>
        <h3 className="font-display text-lg font-black">Packaging Recommendation</h3>
        <GuidanceCard what="Use the approved package and protection profile." why="The profile balances damage prevention, dimensional weight, battery rules, and shipping cost." next="Create and measure the sealed TCDS package."/>
        {task.packaging ? <div className="mt-3 rounded-2xl border border-tcds-gold/30 bg-tcds-gold/10 p-4"><div className="flex items-center gap-2"><Box className="text-tcds-goldDeep"/><p className="font-black">{task.packaging.packageCode}</p><span className="ml-auto text-xs font-black">{Math.round(task.packaging.confidence * 100)}%</span></div><p className="mt-2 text-sm font-semibold">{task.packaging.description}</p><ul className="mt-2 space-y-1 text-sm text-tcds-muted">{task.packaging.protection.map((x) => <li key={x}>✓ {x}</li>)}</ul></div> : !contentsVerified && <p className="mt-2 text-sm text-tcds-muted">Recommendation will load after contents are verified.</p>}
        <PackagingSelector task={task} disabled={protectedLocked || !online} onSubmit={submitControl}/>
      </ScreenCard></section>

      <section id="stage-measurements"><ScreenCard>
        <h3 className="font-display text-lg font-black">Package Measurement</h3>
        <GuidanceCard what="Place the completed package on the scale and confirm all three dimensions." why="Measured values control service availability, protection rules, and dimensional shipping cost." next="Capture packing evidence and seal the package."/>
        <div className="mt-3 grid grid-cols-2 gap-2"><Metric icon={<Scale size={18}/>} label="Weight" value={task.measurement.weightLb ? `${task.measurement.weightLb} lb` : 'Pending'}/><Metric icon={<PackageCheck size={18}/>} label="Dimensions" value={task.measurement.lengthIn ? `${task.measurement.lengthIn}×${task.measurement.widthIn}×${task.measurement.heightIn} in` : 'Pending'}/></div>
        <p className="mt-3 text-xs font-semibold text-tcds-muted">Source: {displayEvidenceError ? 'EVIDENCE_UNAVAILABLE' : (displayEvidence?.measurement.source ?? 'UNKNOWN')} · Stable scale reading: {displayEvidence?.measurement.stable ? 'Yes' : 'No'}</p><InlineFieldGuidance message={inline('weight') || inline('length') || inline('width') || inline('height')}/>
        <MeasurementForm task={task} disabled={protectedLocked || !online} onSubmit={submitControl}/>
      </ScreenCard></section>

      <section id="stage-evidence"><ScreenCard>
        <h3 className="font-display text-lg font-black">Packing Evidence</h3><GuidanceCard what="Capture every required artifact before sealing." why="Evidence protects TCDS in carrier, customer, return, and fraud disputes." next="The system validates hashes and image quality before shipping authorization."/>
        <div className="mt-3 grid grid-cols-4 gap-2 text-center"><Metric label="Required" value={String(task.evidence.required)}/><Metric label="Accepted" value={String(task.evidence.accepted)}/><Metric label="Pending" value={String(task.evidence.pending)}/><Metric label="Rejected" value={String(task.evidence.rejected)}/></div>
        <button onClick={() => navigate(`/photos?mode=PACKING_EVIDENCE&taskId=${encodeURIComponent(task.taskId)}`)} className="mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-tcds-line bg-white font-black"><Camera size={18}/> Capture Packing Evidence</button>
        <SealPackageCard task={task} disabled={protectedLocked || !online} onSubmit={submitControl}/>
      </ScreenCard></section>

      <section id="stage-address"><ScreenCard>
        <h3 className="font-display text-lg font-black">Address & Protection</h3><GuidanceCard what="Validate the destination and review any carrier correction." why="Label purchase is blocked until one deliverable address and all protection requirements are approved." next="Retrieve ranked carrier options."/>
        <div className="mt-3 rounded-2xl bg-tcds-surface p-3"><p className="text-xs font-black uppercase tracking-[.14em] text-tcds-muted">Address</p><p className="mt-1 font-black">{task.address.status}</p>{task.address.entered && task.address.normalized && task.address.entered !== task.address.normalized && <div className="mt-2 text-sm"><p><strong>Entered:</strong> {task.address.entered}</p><p><strong>Carrier normalized:</strong> {task.address.normalized}</p></div>}{task.address.normalized && !task.address.entered && <p className="mt-1 text-sm text-tcds-muted">{task.address.normalized}</p>}</div>
        <div className="mt-2 rounded-2xl bg-tcds-surface p-3"><p className="text-xs font-black uppercase tracking-[.14em] text-tcds-muted">Protection policy</p><p className="mt-1 font-black">${task.protection.declaredValue.toFixed(2)} · {task.protection.routing}</p><p className="mt-1 text-sm text-tcds-muted">Insurance {task.protection.insuranceRequired ? 'required' : 'not required'} · Signature {task.protection.signatureRequired ? 'required' : 'not required'}</p></div><InlineFieldGuidance message={inline('address')}/>
      </ScreenCard></section>

      <section id="stage-rates"><ScreenCard><h3 className="font-display text-lg font-black">Carrier Options</h3><GuidanceCard what="Select the approved service recommended by Domain 3." why="The ranking considers cost, delivery confidence, loss risk, insurance, signature, and profit impact." next="Authorize one idempotent carrier-label purchase."/><div className="mt-3 space-y-2">{task.rates.length ? task.rates.map((rate) => <RateCard key={rate.quoteId} rate={rate} selected={rate.quoteId === task.selectedQuoteId} disabled={protectedLocked || !online} onSelect={() => void mutate(() => packShipApi.selectRate(shipmentId, rate.quoteId), 'Carrier service selected', `${rate.carrier} ${rate.service}`)}/>) : <p className="text-sm text-tcds-muted">Rates appear after packing, measurements, address validation, and risk evaluation pass.</p>}</div><InlineFieldGuidance message={inline('rate')}/></ScreenCard></section>

      <ScreenCard><h3 className="font-display text-lg font-black">Shipping Authorization</h3><p className="mt-1 text-sm text-tcds-muted">External carrier calls occur outside the packing transaction and remain idempotent.</p><div className="mt-3 grid grid-cols-2 gap-2"><Action label="Validate Address" disabled={!shipmentId || protectedLocked || !online} onClick={() => void mutate(() => packShipApi.validateAddress(shipmentId), 'Address validation completed')}/><Action label="Evaluate Risk" disabled={!shipmentId || protectedLocked || !online} onClick={() => void mutate(() => packShipApi.evaluateRisk(shipmentId), 'Shipping risk evaluated')}/><Action label="Retrieve Rates" disabled={!shipmentId || protectedLocked || !online} onClick={() => void mutate(() => packShipApi.getRates(shipmentId), 'Rate options refreshed')}/><Action label="Purchase Label" disabled={!shipmentId || !task.selectedQuoteId || protectedLocked || !online} onClick={() => { const shipment = shipmentId; const bound = bindPackShipManualOperation((operation) => packShipApi.purchaseLabel(shipment, operation)); void mutate(bound.run, 'Carrier label purchased', 'Print and scan-verify the existing label before outbound staging.', true); }}/></div></ScreenCard>

      <section id="stage-label"><ScreenCard>
        <h3 className="font-display text-lg font-black">Carrier Label & Outbound</h3>
        <p className="mt-2 text-sm text-tcds-muted">Tracking: {displayEvidence?.trackingNumber ?? 'Not available from authoritative evidence'}</p><GuidanceCard what={labelGuide.what} why="The package barcode proves the carton; the tracking barcode proves the carrier shipment." next={labelGuide.next}/>
        <div className="mt-3 rounded-2xl bg-tcds-black p-4 text-white"><div className="flex items-center gap-2"><Truck className="text-tcds-gold"/><p className="font-black">{task.carrierLabel.status}</p></div><p className="mt-2 text-sm text-white/60">{task.carrierLabel.trackingNumber || 'Tracking is created only after an idempotent label purchase.'}</p></div>
        {selectedRate && <p className="mt-3 text-sm font-semibold">Selected: {selectedRate.carrier} {selectedRate.service} · {selectedRate.currency} {selectedRate.totalCost.toFixed(2)}</p>}
        <button disabled={!shipmentId || task.carrierLabel.status !== 'LABEL_PURCHASED' || protectedLocked || !online} onClick={() => { const shipment = shipmentId; const bound = bindPackShipManualOperation((operation) => packShipApi.printLabel(shipment, operation)); void mutate(bound.run, 'Label print queued', 'Use the existing purchased label; do not repurchase it.', true); }} className="mt-3 min-h-14 w-full rounded-2xl border border-tcds-line bg-white font-black disabled:cursor-not-allowed disabled:opacity-50">Print through Device Gateway</button>
        <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); submitLabelPair(); }}><input aria-label="Carrier tracking barcode" enterKeyHint="next" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); packageInputRef.current?.focus(); } }} maxLength={256} autoComplete="off" spellCheck={false} disabled={!pairOpen} value={trackingScan} onChange={(e) => { setTrackingScan(e.target.value); clearRefused('pair'); }} className={`${fieldClass} w-full`} placeholder={task.carrierLabel.status === 'SCAN_VERIFIED' ? 'Tracking verified' : 'Scan carrier tracking barcode'}/><InlineFieldGuidance message={inline('tracking')}/><input ref={packageInputRef} aria-label="TCDS package barcode" enterKeyHint="go" maxLength={256} autoComplete="off" spellCheck={false} disabled={!pairOpen} value={packageScan} onChange={(e) => { setPackageScan(e.target.value); clearRefused('pair'); }} className={`${fieldClass} w-full`} placeholder={task.carrierLabel.status === 'SCAN_VERIFIED' ? 'Package verified' : 'Scan TCDS package barcode'}/><InlineFieldGuidance message={inline('package')}/>{refusedNote('pair')}<button type="submit" disabled={!pairOpen || !trackingEntry || !packageEntry || protectedLocked || !online} className={`min-h-14 w-full rounded-2xl bg-tcds-black font-black text-white ${submitClass}`}>Verify Package ↔ Tracking Link</button></form>
      </ScreenCard></section>

      <section id="stage-outbound"><ScreenCard><h3 className="font-display text-lg font-black">Authoritative Completion Gate</h3><p className="mt-1 text-sm text-tcds-muted">Tap a failed gate to jump to the stage that needs attention.</p><div className="mt-3"><CompletionGateCard gates={task.completionGates} onGateSelect={(gate) => { const map: Record<string,string> = { CONTENTS:'stage-contents', PACKAGING:'stage-packaging', MEASUREMENTS:'stage-measurements', EVIDENCE:'stage-evidence', ADDRESS:'stage-address', RATES:'stage-rates', LABEL:'stage-label', OUTBOUND:'stage-outbound' }; document.getElementById(map[gate.stage || ''] || 'stage-outbound')?.scrollIntoView({ behavior:'smooth', block:'start' }); }}/></div></ScreenCard>
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); submitOutbound(); }}><input aria-label="Outbound staging location" enterKeyHint="go" maxLength={256} autoComplete="off" spellCheck={false} disabled={!outboundOpen} value={outboundScan} onChange={(e) => { setOutboundScan(e.target.value); clearRefused('outbound'); }} className={`${fieldClass} w-full`} placeholder={staged ? 'Package staged' : outboundOpen ? 'Scan outbound staging location' : 'Opens after the package and tracking are verified'}/>{refusedNote('outbound')}<InlineFieldGuidance message={inline('outbound')}/><PrimaryButton type="submit" disabled={!outboundOpen || !outboundEntry || protectedLocked || !online}>Stage Package for Carrier Handoff</PrimaryButton><p className="text-center text-xs font-semibold text-tcds-muted">The item becomes SHIPPED only after carrier acceptance—not when the label is printed.</p></form>
      </section>
    </div>
    <MessageDetailSheet message={detailMessage} onClose={() => setDetailMessage(null)} onPrimary={() => { setDetailMessage(null); handlePrimary(); }} onSecondary={() => setDetailMessage(null)}/>
  </>;
}

// G6-UI-02: same local date and time as the packing queue (PackShipQueueScreen); a value that isn't a date is shown as sent.
export function formatCarrierCutoff(value?: string | null): string {
  if (!value) return 'Not assigned';
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toLocaleString() : value;
}
function Metric({ icon, label, value }: { icon?: JSX.Element; label: string; value: string }) { return <div className="min-w-0 rounded-2xl bg-tcds-surface p-3">{icon && <span className="text-tcds-gold">{icon}</span>}<p className="mt-1 text-[10px] font-black uppercase tracking-[.14em] text-tcds-muted">{label}</p><p className="break-words font-black text-tcds-ink">{value}</p></div>; }
function Action({ label, disabled, onClick }: { label: string; disabled: boolean; onClick: () => void }) { return <button disabled={disabled} onClick={onClick} className="min-h-14 rounded-2xl border border-tcds-line bg-white px-3 text-sm font-black disabled:cursor-not-allowed disabled:opacity-50">{label}</button>; }
function RateCard({ rate, selected, disabled, onSelect }: { rate: RateOption; selected: boolean; disabled: boolean; onSelect: () => void }) { return <button onClick={onSelect} disabled={disabled || rate.approvalRequired} className={`w-full rounded-2xl border p-4 text-left disabled:opacity-60 ${selected ? 'border-tcds-gold bg-tcds-gold/10' : 'border-tcds-line bg-white'}`}><div className="flex justify-between gap-3"><div><p className="font-black">{rate.carrier} {rate.service}</p><p className="text-xs text-tcds-muted">Delivery {rate.estimatedDelivery} · On-time {Math.round(rate.onTimeConfidence * 100)}%</p></div><p className="font-black">{rate.currency} {rate.totalCost.toFixed(2)}</p></div><div className="mt-2 flex flex-wrap gap-2 text-[10px] font-black uppercase tracking-[.12em]"><span>{rate.lossRisk} risk</span><span>Profit {rate.profitImpact >= 0 ? '+' : ''}{rate.profitImpact.toFixed(2)}</span>{rate.recommended && <span className="text-tcds-green">Recommended</span>}{rate.approvalRequired && <span className="text-tcds-warning">Approval required</span>}</div></button>; }
