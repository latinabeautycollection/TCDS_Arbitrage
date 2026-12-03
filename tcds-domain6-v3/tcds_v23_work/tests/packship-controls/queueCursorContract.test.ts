import { describe, expect, it } from 'vitest';
import { assertQueueResponse } from '../../src/features/packShip/types/packShipQueueTypes';
const base={contractVersion:'packship.queue.v1.1',scope:'available',tasks:[],generatedAt:'2026-12-03T14:00:00Z'};
describe('signed queue cursor transport',()=>{
 it('accepts signed payload dot base64url signature',()=>{
  const cursor='QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo='.replace('=','')+'.'+'A'.repeat(43);
  expect(assertQueueResponse({...base,tasks:[{taskId:'11111111-1111-4111-8111-111111111111',taskNumber:'PK-TEST',taskStatus:'READY',priority:50,rowVersion:1,stationCode:null,claimState:'AVAILABLE',claimExpiresAt:null,carrierCutoffAt:null,expectedItemCount:2,verifiedItemCount:0,blockingExceptionCount:0}],nextCursor:cursor},'available',25).nextCursor).toBe(cursor);
 });
 it('rejects malformed cursor transport',()=>{expect(()=>assertQueueResponse({...base,nextCursor:'unsigned'},'available',25)).toThrow();});
});
