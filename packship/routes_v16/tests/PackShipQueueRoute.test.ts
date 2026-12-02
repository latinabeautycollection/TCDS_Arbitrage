import express from 'express';
import request from 'supertest';
import { buildPackShipRoutes } from '../src/domains/packShip/routes/packShipRoutes';
import { PackShipPrincipalResolver } from '../src/domains/packShip/auth/PackShipPrincipalResolver';
import type { PackShipRouteService } from '../src/domains/packShip/services/PackShipRouteService';

const SID='11111111-1111-4111-8111-111111111111';
function harness(auth=true) {
  const invocations: unknown[][] = [];
  const resolver=new PackShipPrincipalResolver(async()=>({
    authenticated:auth,activeSession:auth,deviceAssertionVerified:auth,
    restrictedSession:false,authSessionId:SID,permissions:['PACKSHIP_PACK']
  }));
  const service={ listTasks: async (...args:unknown[])=>{
    invocations.push(args);
    return { contractVersion:'packship.queue.v1',scope:args[1],
      tasks:[],nextCursor:null,generatedAt:'2026-12-02T00:00:00Z' };
  }} as unknown as PackShipRouteService;
  const app=express();
  app.use(buildPackShipRoutes({principalResolver:resolver,service}));
  app.use((e:any,_req:any,res:any,_next:any)=>res.status(e.status||500).json({code:e.code||'ERROR'}));
  return {app,invocations};
}
describe('PS-Q01 protected packing queue HTTP interface',()=>{
  it('rejects unauthenticated calls before invoking the reader',async()=>{
    const {app,invocations}=harness(false);
    expect((await request(app).get('/api/v1/packing/tasks')).status).toBe(401);
    expect(invocations).toHaveLength(0);
  });
  it('uses the identity-derived session, never user-supplied session or facility',async()=>{
    const {app,invocations}=harness();
    const result=await request(app).get('/api/v1/packing/tasks?scope=mine&limit=25');
    expect(result.status).toBe(200);
    expect(result.headers['cache-control']).toContain('no-store');
    expect(invocations).toEqual([[SID,'mine',25,null]]);
  });
  it('refuses unsupported scopes and invalid cursor and page sizes',async()=>{
    const {app,invocations}=harness();
    for (const query of ['scope=blocked','scope=available&limit=99','cursor=not-a-uuid','limit=-1']) {
      expect((await request(app).get('/api/v1/packing/tasks?'+query)).status).toBe(400);
    }
    expect(invocations).toHaveLength(0);
  });
});
