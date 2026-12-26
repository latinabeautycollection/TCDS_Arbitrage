import type { PackingStage } from '../types/packShipTypes';
const stages: Array<{ id: PackingStage; label: string }> = [
  { id: 'CONTENTS', label: 'Contents' }, { id: 'PACKAGING', label: 'Pack' }, { id: 'MEASUREMENTS', label: 'Measure' },
  { id: 'EVIDENCE', label: 'Evidence' }, { id: 'ADDRESS', label: 'Address' }, { id: 'RATES', label: 'Rate' },
  { id: 'CARRIER_LABEL', label: 'Label' }, { id: 'OUTBOUND', label: 'Stage' },
];
// G6-UI-01: the server also sends stages that have no step of their own (SEALED after the seal). Each shows on the
// step it belongs to, so the bar never falls back to step 1. An unknown stage highlights nothing rather than a wrong step.
const shownAs: Partial<Record<PackingStage, PackingStage>> = {
  ITEM_LABEL: 'PACKAGING', SEALED: 'EVIDENCE', RISK: 'ADDRESS', LABEL_VERIFY: 'CARRIER_LABEL',
};
export function progressRailIndex(stage: PackingStage): number {
  const shown = shownAs[stage] ?? stage;
  return stages.findIndex((s) => s.id === shown);
}
export function ProgressRail({ stage }: { stage: PackingStage }) {
  const active = progressRailIndex(stage);
  return <div className="flex gap-2 overflow-x-auto pb-1">
    {stages.map((s, i) => <div key={s.id} aria-current={i === active ? 'step' : undefined} className={`min-w-[82px] rounded-2xl border px-3 py-2 text-center ${i < active ? 'border-tcds-green/20 bg-green-50' : i === active ? 'border-tcds-gold bg-tcds-gold/10' : 'border-tcds-line bg-white'}`}>
      <p className="text-[10px] font-black uppercase tracking-[.12em] text-tcds-muted">{i + 1}</p>
      <p className="text-xs font-black text-tcds-ink">{s.label}</p>
    </div>)}
  </div>;
}
