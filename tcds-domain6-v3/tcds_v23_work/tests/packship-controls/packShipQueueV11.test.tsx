import { fireEvent,render,screen,waitFor } from '@testing-library/react';
import { MemoryRouter,useLocation } from 'react-router-dom';
import { afterEach,beforeEach,describe,expect,it,vi } from 'vitest';
vi.mock('../../src/components/AppHeader',()=>({AppHeader:()=>null}));
vi.mock('../../src/features/auth/context/AuthContext',()=>({useAuth:()=>({session:{authenticated:true,context:{userId:'A',deviceId:'B',facilityId:'C'}}})}));
import { PackShipQueueScreen } from '../../src/features/packShip/PackShipQueueScreen';
const TASK='11111111-1111-4111-8111-111111111111';
const response={contractVersion:'packship.queue.v1.1',scope:'mine',
  tasks:[{taskId:TASK,taskNumber:'PK-TEST-V11',taskStatus:'READY',priority:50,
    rowVersion:1,stationCode:null,expectedItemCount:2,verifiedItemCount:1,blockingExceptionCount:0,claimState:'MINE',claimExpiresAt:null,carrierCutoffAt:null}],
  nextCursor:null,generatedAt:'2026-12-02T00:00:00Z'};
function CurrentRoute(){const l=useLocation();return <span data-testid="pathname">{l.pathname+l.search}</span>}
beforeEach(()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,status:200,json:async()=>response,headers:{get:()=>null}})));
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks()});
describe('installed packing queue',()=>{
  it('opens task through in-app navigation, without any claim mutation',async()=>{
    render(<MemoryRouter initialEntries={['/pack-ship']}>
      <PackShipQueueScreen/><CurrentRoute/>
    </MemoryRouter>);
    expect(await screen.findByText('PK-TEST-V11')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Open Packing Task'}));
    await waitFor(()=>expect(screen.getByTestId('pathname').textContent).toBe('/pack-ship?taskId='+TASK));
    const calls=vi.mocked(fetch).mock.calls;
    expect(calls).toHaveLength(1);
    expect(String(calls[0][0])).toContain('/api/v1/packing/tasks?');
    expect(calls.some(([url])=>String(url).includes('/claim'))).toBe(false);
  });
  it('does not present a task when the API rejects the session',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>({ok:false,status:401,json:async()=>({code:'SESSION_EXPIRED'}),headers:{get:()=>null}})));
    render(<MemoryRouter initialEntries={['/pack-ship']}><PackShipQueueScreen/><CurrentRoute/></MemoryRouter>);
    await waitFor(()=>expect(screen.getByTestId('pathname').textContent).toBe('/'));
    expect(screen.queryByText('PK-TEST-V11')).toBeNull();
  });
});
