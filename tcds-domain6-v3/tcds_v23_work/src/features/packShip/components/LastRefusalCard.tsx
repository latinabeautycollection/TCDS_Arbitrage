import { History, X } from 'lucide-react';
import type { LastPackShipRefusal } from '../messages/packShipRefusalMemory';

/**
 * G6-HF03: the last business refusal for this task, kept visible after network warnings, reconnects and re-reads.
 * Review only: it has no actions, and the current task state on this screen always decides what may be done.
 */
export function LastRefusalCard({ refusal, onDismiss }: { refusal: LastPackShipRefusal; onDismiss: () => void }) {
  const { message } = refusal;
  const at = new Date(refusal.receivedAt);
  const time = Number.isNaN(at.getTime()) ? '' : at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return <section aria-label="Last refusal" className="rounded-2xl border border-red-200 bg-white p-4">
    <div className="flex items-start gap-3">
      <History className="mt-0.5 shrink-0 text-tcds-red" size={18}/>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-black uppercase tracking-[.16em] text-tcds-red">Last refusal{time ? ` · ${time}` : ''}</p>
        <p className="mt-1 font-black text-tcds-ink">{message.title}</p>
        <p className="mt-1 text-sm text-tcds-ink">Next step: {message.nextAction}</p>
        <p className="mt-2 break-all text-xs text-tcds-muted">{message.code}{message.supportReference ? ` · Reference ${message.supportReference}` : ''}{message.requestId ? ` · Request ${message.requestId}` : ''}</p>
      </div>
      <button type="button" onClick={onDismiss} aria-label="Dismiss last refusal" className="tcds-focus -m-1 rounded-lg p-1 text-tcds-muted"><X size={18}/></button>
    </div>
  </section>;
}
