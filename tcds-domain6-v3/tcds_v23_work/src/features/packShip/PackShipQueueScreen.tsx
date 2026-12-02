import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ClipboardList, RefreshCw } from 'lucide-react';
import { AppHeader } from '../../components/AppHeader';
import { ScreenCard } from '../../components/ScreenCard';
import { packShipApi, PackShipApiError } from './services/packShipApi';
import type { PackShipQueueScope, PackShipQueueTask } from './types/packShipQueueTypes';

const PAGE_SIZE = 25;

export function PackShipQueueScreen() {
  const navigate = useNavigate();
  const [scope,setScope] = useState<PackShipQueueScope>('mine');
  const [tasks,setTasks] = useState<PackShipQueueTask[]>([]);
  const [cursor,setCursor] = useState<string|null>(null);
  const [loading,setLoading] = useState(true);
  const [loadingMore,setLoadingMore] = useState(false);
  const [error,setError] = useState<string|null>(null);
  const [online,setOnline] = useState(navigator.onLine);
  const generation = useRef(0);

  const load = useCallback(async (more=false) => {
    if (!navigator.onLine) {
      setOnline(false);
      setError('Offline — reconnect to retrieve authorized packing tasks.');
      setLoading(false); setLoadingMore(false);
      return;
    }
    const generationId = ++generation.current;
    if (more) setLoadingMore(true); else setLoading(true);
    setError(null);
    try {
      const page = await packShipApi.listTasks(scope,PAGE_SIZE,more?cursor:null);
      if (generationId!==generation.current) return;
      if (page.contractVersion!=='packship.queue.v1' || page.scope!==scope ||
          !Array.isArray(page.tasks) || page.tasks.length>PAGE_SIZE) {
        throw new Error('Invalid packing queue response');
      }
      setTasks(current=>more
        ? [...current,...page.tasks.filter(item=>!current.some(old=>old.taskId===item.taskId))]
        : page.tasks);
      setCursor(page.nextCursor);
    } catch (caught) {
      if (generationId!==generation.current) return;
      setError(caught instanceof PackShipApiError && caught.code==='SESSION_EXPIRED'
        ? 'Your session expired. Sign in again to view packing tasks.'
        : 'Unable to retrieve authorized packing tasks. Refresh to retry.');
      if (!more) {setTasks([]);setCursor(null);}
    } finally {
      if (generationId===generation.current) {setLoading(false);setLoadingMore(false);}
    }
  },[cursor,scope]);

  useEffect(()=>{
    setTasks([]);setCursor(null);
    let active=true;
    const fetchInitial=async()=>{
      const id=++generation.current;
      setLoading(true);setError(null);
      try {
        if (!navigator.onLine) throw new Error('offline');
        const page=await packShipApi.listTasks(scope,PAGE_SIZE,null);
        if(!active || id!==generation.current)return;
        if(page.contractVersion!=='packship.queue.v1'||page.scope!==scope||
          !Array.isArray(page.tasks)||page.tasks.length>PAGE_SIZE) throw new Error('invalid');
        setTasks(page.tasks);setCursor(page.nextCursor);
      }catch(e){
        if(!active||id!==generation.current)return;
        setError(navigator.onLine?'Unable to retrieve authorized packing tasks. Refresh to retry.':
          'Offline — reconnect to retrieve authorized packing tasks.');
      }finally{if(active&&id===generation.current)setLoading(false);}
    };
    void fetchInitial();
    return ()=>{active=false;++generation.current;};
  },[scope]);

  useEffect(()=>{
    const on=()=>{setOnline(true);setTasks([]);setCursor(null);void load(false);};
    const off=()=>{setOnline(false);++generation.current;setTasks([]);setCursor(null);
      setLoading(false);setLoadingMore(false);
      setError('Offline — reconnect to retrieve authorized packing tasks.');};
    window.addEventListener('online',on);window.addEventListener('offline',off);
    return ()=>{window.removeEventListener('online',on);window.removeEventListener('offline',off);};
  },[load]);

  return <>
    <AppHeader title="Pack & Ship" subtitle="Authorized packing queue"/>
    <main className="mx-auto max-w-md space-y-4 p-4 pb-28">
      <ScreenCard>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2"><ClipboardList size={20}/><h2 className="font-black">Packing Tasks</h2></div>
          <button type="button" aria-label="Refresh packing queue" disabled={!online||loading||loadingMore}
            className="min-h-12 rounded-xl border px-3 disabled:opacity-50" onClick={()=>void load(false)}>
            <RefreshCw size={18}/>
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-2" role="group" aria-label="Queue scope">
          {(['mine','available'] as const).map(k=><button key={k} type="button"
            aria-pressed={scope===k} className={`min-h-12 rounded-xl border px-3 text-sm font-black ${scope===k?'bg-tcds-black text-white':'bg-white text-tcds-ink'}`}
            onClick={()=>{if(k!==scope)setScope(k);}}>
              {k==='mine'?'My Tasks':'Available Tasks'}
            </button>)}
        </div>
        <p className="mt-3 text-xs text-tcds-muted">Opening a task does not claim it. The server validates each action.</p>
      </ScreenCard>
      {!online&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold">Offline — packing queue is unavailable.</p>}
      {error&&<p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold">{error}</p>}
      {loading?<ScreenCard><p role="status">Loading authorized packing tasks…</p></ScreenCard>
        :!error&&tasks.length===0?<ScreenCard><p role="status">No {scope==='mine'?'claimed':'available'} packing tasks in your authorized facility.</p></ScreenCard>
        :tasks.map(t=><ScreenCard key={t.taskId}>
          <div className="min-w-0">
            <p className="break-all font-black">{t.taskNumber}</p>
            <p className="mt-1 text-xs text-tcds-muted">Status: {t.taskStatus} · Station: {t.stationCode??'Not assigned'}</p>
            <p className="mt-1 text-xs text-tcds-muted">Claim: {t.claimState==='MINE'?'Held by this operator and device':'Available at last refresh'} · Priority: {t.priority}</p>
          </div>
          <button type="button" disabled={!online} className="mt-3 min-h-12 w-full rounded-xl bg-tcds-black px-4 font-black text-white disabled:opacity-50"
            onClick={()=>navigate(`/pack-ship?taskId=${encodeURIComponent(t.taskId)}`)}>
            Open Packing Task
          </button>
        </ScreenCard>)}
      {cursor&&!loading&&!error&&<button type="button" disabled={!online||loadingMore}
        className="min-h-12 w-full rounded-xl border bg-white font-black disabled:opacity-50"
        onClick={()=>void load(true)}>{loadingMore?'Loading…':'Load more tasks'}</button>}
    </main>
  </>;
}
