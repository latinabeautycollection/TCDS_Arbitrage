import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppHeader } from '../../components/AppHeader';
import { useAuth } from '../auth/context/AuthContext';
import { ScreenCard } from '../../components/ScreenCard';
import { packShipApi, PackShipApiError } from './services/packShipApi';
import { assertQueueResponse, type PackShipQueueItem, type PackShipQueueScope } from './types/packShipQueueTypes';

const PAGE_SIZE = 25;

/** Queue selection is a READ/navigation action, never an implicit task claim. */
export function PackShipQueueScreen() {
  const navigate = useNavigate();
  const { session } = useAuth();
  const identityKey = JSON.stringify([session.authenticated,
    session.context?.userId ?? null,session.context?.deviceId ?? null,
    session.context?.facilityId ?? null]);
  const [scope, setScope] = useState<PackShipQueueScope>('mine');
  const [taskSearch, setTaskSearch] = useState('');
  const [searchBusy, setSearchBusy] = useState(false);
  const [tasks, setTasks] = useState<PackShipQueueItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  // Render-time principal guard prevents even a single frame of a previous user's queue.
  const identityRef = useRef(identityKey);
  identityRef.current = identityKey;
  const [fetchedForIdentity,setFetchedForIdentity] = useState<string|null>(null);
  const visibleTasks = fetchedForIdentity===identityKey ? tasks : [];
  const requestVersion = useRef(0);
  const searchVersion = useRef(0);

  const load = useCallback(async (targetScope: PackShipQueueScope, after: string | null) => {
    const expectedIdentity = identityRef.current;
    const version = ++requestVersion.current;
    if (!after) setFetchedForIdentity(null);
    setLoading(true);
    setError(null);
    try {
      if (!navigator.onLine) throw new Error('OFFLINE');
      const result = assertQueueResponse(await packShipApi.listTasks(targetScope, PAGE_SIZE, after), targetScope, PAGE_SIZE);
      if (version !== requestVersion.current || identityRef.current!==expectedIdentity) return;
      setTasks(previous => after ? [...previous, ...result.tasks.filter(t => !previous.some(p => p.taskId === t.taskId))] : result.tasks);
      setCursor(result.nextCursor);
      setFetchedForIdentity(expectedIdentity);
    } catch (e) {
      if (version !== requestVersion.current || identityRef.current!==expectedIdentity) return;
      if (e instanceof PackShipApiError && e.code === 'SESSION_EXPIRED') {
        setTasks([]); setCursor(null);
        navigate('/', {replace:true, state:{from:'/pack-ship'}});
        return;
      }
      setError(navigator.onLine
        ? 'Packing tasks could not be retrieved. Check your session and retry.'
        : 'Offline — reconnect to retrieve authorized tasks.');
      // Never continue to present cached task visibility as currently authorized.
      setTasks([]);
      setCursor(null);
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [navigate]);

  const searchTask = useCallback(async () => {
    const input=taskSearch.trim();
    if (!/^PK-[A-Za-z0-9-]{3,61}$/.test(input) || !navigator.onLine) {
      setError('Enter a valid packing task number while online.');
      return;
    }
    const expectedIdentity=identityRef.current;
    const searchId=++searchVersion.current;
    setSearchBusy(true);setError(null);
    try {
      const result=await packShipApi.lookupTaskNumber(input);
      if(searchId!==searchVersion.current || identityRef.current!==expectedIdentity || !navigator.onLine)return;
      if (result.found && result.taskId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(result.taskId)) {
        navigate(`/pack-ship?taskId=${encodeURIComponent(result.taskId)}`);
      } else setError('No authorized active packing task matched this exact number.');
    } catch(e) {
      if(searchId!==searchVersion.current || identityRef.current!==expectedIdentity)return;
      if (e instanceof PackShipApiError && e.code==='SESSION_EXPIRED') {
        setTasks([]);navigate('/',{replace:true,state:{from:'/pack-ship'}});
      } else setError('Task lookup unavailable. Retry or use the queue.');
    } finally {if(searchId===searchVersion.current)setSearchBusy(false);}
  },[navigate,taskSearch]);

  useEffect(() => {
    ++searchVersion.current;
    setSearchBusy(false);
    setTasks([]);setCursor(null);setFetchedForIdentity(null);
    void load(scope, null);
    return () => { ++requestVersion.current; ++searchVersion.current; };
  }, [scope, load, identityKey]);

  useEffect(() => {
    const reconnect = () => { setOnline(true); void load(scope, null); };
    const disconnect = () => {
      ++requestVersion.current; ++searchVersion.current;
      setSearchBusy(false);
      setOnline(false); setTasks([]); setCursor(null); setLoading(false);
      setError('Offline — reconnect to retrieve authorized tasks.');
    };
    const foreground = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void load(scope, null);
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', disconnect);
    document.addEventListener('visibilitychange', foreground);
    return () => {
      ++searchVersion.current;
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', disconnect);
      document.removeEventListener('visibilitychange', foreground);
    };
  }, [scope, load, identityKey]);

  return <>
    <AppHeader title="Pack & Ship" subtitle="Authorized packing queue" />
    <main className="mx-auto max-w-md space-y-4 p-4 pb-28">
      <ScreenCard>
        <h2 className="font-black">Packing Queue</h2>
        <p className="mt-2 text-sm text-tcds-muted">Opening a task does not claim it. The server checks permissions and claims again.</p>
        <div className="mt-3 grid grid-cols-2 gap-2" role="group" aria-label="Packing queue scope">
          {(['mine', 'available'] as const).map(value =>
            <button key={value} type="button" aria-pressed={scope === value}
              className={`min-h-12 rounded-xl border px-3 font-black ${scope === value ? 'bg-tcds-black text-white' : 'bg-white'}`}
              onClick={() => { if (value !== scope) { setTasks([]); setCursor(null); setScope(value); } }}>
              {value === 'mine' ? 'My Tasks' : 'Available Tasks'}
            </button>)}
        </div>
        <form className="mt-3 space-y-2" onSubmit={e=>{e.preventDefault();void searchTask();}}>
          <label htmlFor="packing-task-number" className="block text-xs font-semibold">Find exact packing task number</label>
          <input id="packing-task-number" value={taskSearch} onChange={e=>setTaskSearch(e.target.value)}
            maxLength={64} autoComplete="off" autoCapitalize="characters" spellCheck={false}
            className="min-h-12 w-full min-w-0 rounded-xl border border-tcds-line px-3 text-base"
            placeholder="PK-..." />
          <button type="submit" disabled={searchBusy||!online} className="min-h-12 w-full rounded-xl border font-bold disabled:opacity-50">{searchBusy?'Finding…':'Find Packing Task'}</button>
        </form>
        <button type="button" disabled={loading || !online} className="mt-3 min-h-12 w-full rounded-xl border font-black disabled:opacity-50"
          onClick={() => void load(scope, null)}>Refresh Queue</button>
      </ScreenCard>
      {!online && <p role="alert" className="rounded-xl bg-red-50 p-3">Offline — queue access is unavailable.</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3">{error}</p>}
      {loading && <p role="status">Loading authorized tasks…</p>}
      {!loading && !error && visibleTasks.length === 0 && <ScreenCard><p role="status">No tasks are currently visible in this scope.</p></ScreenCard>}
      {!error && visibleTasks.map(task =>
        <ScreenCard key={task.taskId}>
          <p className="break-all font-black">{task.taskNumber}</p>
          <p className="mt-2 text-sm text-tcds-muted">{task.taskStatus} · Station: {task.stationCode ?? 'Not assigned'}</p>
          <p className="mt-1 text-sm text-tcds-muted">Claim: {task.claimState === 'MINE' ? 'Held by this operator/device' : 'Available at last refresh'}</p>
          <p className="mt-1 text-xs text-tcds-muted">Contents: {task.verifiedItemCount}/{task.expectedItemCount} verified · Blocking exceptions: {task.blockingExceptionCount}</p>
          <p className="mt-1 text-xs text-tcds-muted">Priority: {task.priority} · Carrier cutoff: {task.carrierCutoffAt ? new Date(task.carrierCutoffAt).toLocaleString() : 'Not assigned'}</p>
          <button type="button" disabled={!online || loading}
            className="mt-3 min-h-12 w-full rounded-xl bg-tcds-black text-white font-black disabled:opacity-50"
            onClick={() => navigate(`/pack-ship?taskId=${encodeURIComponent(task.taskId)}`)}>Open Packing Task</button>
        </ScreenCard>)}
      {cursor && !error && <button type="button" disabled={!online || loading}
        className="min-h-12 w-full rounded-xl border font-black disabled:opacity-50"
        onClick={() => void load(scope, cursor)}>Load More</button>}
    </main>
  </>;
}
