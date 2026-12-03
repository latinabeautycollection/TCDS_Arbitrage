process.env.PACKSHIP_QUEUE_CURSOR_HMAC_KEY='11'.repeat(32);
import express from 'express';
import request from 'supertest';
import { buildPackShipQueueRoute } from '../src/domains/packShip/routes/packShipQueueRoutes';
import { PackShipPrincipalResolver } from '../src/domains/packShip/auth/PackShipPrincipalResolver';
import type { PackShipRouteService } from '../src/domains/packShip/services/PackShipRouteService';
const SESSION='11111111-1111-4111-8111-111111111111';
function harness(authenticated=true) {
  const calls:unknown[][]=[];
  const resolver=new PackShipPrincipalResolver(async()=>({
    authenticated,activeSession:authenticated,deviceAssertionVerified:authenticated,
    restrictedSession:false,authSessionId:SESSION,permissions:['PACKSHIP_PACK']
  }));
  const service={listTasks:async(...args:unknown[])=>{
    calls.push(args);
    return {contractVersion:'packship.queue.v1.1',scope:args[1],tasks:[],
      nextCursor:null,generatedAt:'2026-12-02T00:00:00Z'};
  }} as unknown as PackShipRouteService;
  const app=express();app.use(buildPackShipQueueRoute({principalResolver:resolver,service}));
  app.use((e:any,_req:any,res:any,_next:any)=>res.status(e.status||500).json({code:e.code||'ERROR'}));
  return {app,calls};
}
describe('PS-Q01 queue HTTP contract',()=>{
 it('denies absent session before querying the queue',async()=>{
   const {app,calls}=harness(false);
   expect((await request(app).get('/api/v1/packing/tasks')).status).toBe(401);
   expect(calls).toHaveLength(0);
 });
 it('binds all queue queries to the trusted session',async()=>{
   const {app,calls}=harness();
   const resp=await request(app).get('/api/v1/packing/tasks?scope=mine&limit=25');
   expect(resp.status).toBe(200);expect(resp.headers['cache-control']).toContain('no-store');
   expect(calls).toEqual([[SESSION,'mine',25,null]]);
 });
 it('rejects unsupported scopes, limits, arrays and invalid cursors',async()=>{
   const {app,calls}=harness();
   for (const query of ['scope=blocked','limit=51','cursor=../../etc/passwd',
      'scope=mine&scope=available','limit=25&limit=50']) {
     expect((await request(app).get('/api/v1/packing/tasks?'+query)).status).toBe(400);
   }
   expect(calls).toHaveLength(0);
 });
});
