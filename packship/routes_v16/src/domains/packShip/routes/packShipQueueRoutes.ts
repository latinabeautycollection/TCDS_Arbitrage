import { Router, type Request, type Response } from 'express';
import { routeError } from '../auth/PackShipPrincipalResolver';
import { signQueueCursor, verifyQueueCursor } from '../http/packShipQueueCursor';
import type { PackShipPrincipalResolver } from '../auth/PackShipPrincipalResolver';
import type { PackShipRouteService } from '../services/PackShipRouteService';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function buildPackShipQueueRoute(input:{principalResolver:PackShipPrincipalResolver;service:PackShipRouteService}):Router {
  const r=Router();
  r.get('/api/v1/packing/tasks/lookup',async(req:Request,res:Response,next)=>{
    try {
      const p=await input.principalResolver.resolve(req,res,false);
      const taskNumber=req.query.taskNumber;
      if(typeof taskNumber!=='string'||taskNumber.length>64||
         !/^PK-[A-Za-z0-9-]{3,61}$/.test(taskNumber) ||
         Object.keys(req.query).some(k=>k!=='taskNumber'))
        throw routeError(400,'PACKSHIP_LOOKUP_INVALID');
      res.setHeader('Cache-Control','private, no-store');
      res.json(await input.service.lookupTaskNumber(p.authSessionId,taskNumber));
    }catch(e){next(e)}
  });
  r.get('/api/v1/packing/tasks',async(req:Request,res:Response,next)=>{
    try {
      const p=await input.principalResolver.resolve(req,res,false);
      const scope=req.query.scope===undefined?'available':req.query.scope;
      if(scope!=='mine'&&scope!=='available')throw routeError(400,'PACKSHIP_QUEUE_SCOPE_INVALID');
      const raw=req.query.limit===undefined?'25':req.query.limit;
      if(typeof raw!=='string'||!/^(?:[1-9]|[1-4][0-9]|50)$/.test(raw))throw routeError(400,'PACKSHIP_QUEUE_LIMIT_INVALID');
      const cursor=req.query.cursor;
      if(cursor!==undefined&&typeof cursor!=='string')throw routeError(400,'PACKSHIP_QUEUE_CURSOR_INVALID');
      const rawCursor=verifyQueueCursor(cursor);
      // Unknown query arguments are rejected; never silently ignore an attempted filter.
      if(Object.keys(req.query).some(k=>!['scope','limit','cursor'].includes(k)))throw routeError(400,'PACKSHIP_QUEUE_PARAMETERS_INVALID');
      const result=await input.service.listTasks(p.authSessionId,scope,Number(raw),rawCursor);
      res.setHeader('Cache-Control','private, no-store');
      res.json({...result,nextCursor:signQueueCursor(result.nextCursor)});
    }catch(e){next(e)}
  });
  return r;
}
