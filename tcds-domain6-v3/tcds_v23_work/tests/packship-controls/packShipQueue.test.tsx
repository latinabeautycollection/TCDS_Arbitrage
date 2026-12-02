import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/components/AppHeader',()=>({AppHeader:()=>null}));
import { PackShipQueueScreen } from '../../src/features/packShip/PackShipQueueScreen';

const TASK='11111111-1111-4111-8111-111111111111';
const reply={
  contractVersion:'packship.queue.v1',scope:'mine',
  tasks:[{taskId:TASK,taskNumber:'PK-TEST-01',taskStatus:'READY',priority:1,
    rowVersion:1,stationCode:'LV2STATION',claimState:'MINE',claimExpiresAt:null,
    carrierCutoffAt:null}],nextCursor:null,generatedAt:'2026-12-02T00:00:00Z'
};
beforeEach(()=>{
  vi.stubGlobal('fetch',vi.fn(async (_url:string)=>({
    ok:true,status:200,json:async()=>reply,
    headers:{get:()=>null}
  })));
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('installed Pack/Ship queue entry',()=>{
  it('loads server-authorized tasks and opens existing detail route without claiming',async()=>{
    render(<MemoryRouter initialEntries={['/pack-ship']}>
      <Routes>
        <Route path="/pack-ship" element={<PackShipQueueScreen/>}/>
      </Routes>
    </MemoryRouter>);
    expect(await screen.findByText('PK-TEST-01')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Open Packing Task'}));
    await waitFor(()=>expect(screen.queryByText('PK-TEST-01')).toBeNull());
    const calls=vi.mocked(fetch).mock.calls;
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toContain('/api/v1/packing/tasks?');
    expect(calls[0][1]?.method).toBeUndefined();
  });
  it('shows no invented task when API rejects the request',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>({ok:false,status:403,json:async()=>({code:'DENIED'}),headers:{get:()=>null}})));
    render(<MemoryRouter><PackShipQueueScreen/></MemoryRouter>);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('PK-TEST-01')).toBeNull();
  });
});
