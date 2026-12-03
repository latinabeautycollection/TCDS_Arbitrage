import { createHmac, timingSafeEqual } from 'node:crypto';
import { routeError } from '../auth/PackShipPrincipalResolver';
/** Server-side signing only. Never embed this key in a PWA or Git repository. */
const PURPOSE='TCDS_PACKSHIP_QUEUE_CURSOR_V1.2';
function key():Buffer {
  const value=process.env.PACKSHIP_QUEUE_CURSOR_HMAC_KEY;
  if(!value || !/^[a-f0-9]{64,}$/i.test(value) || value.length%2!==0)
    throw routeError(503,'PACKSHIP_QUEUE_CURSOR_SIGNING_NOT_CONFIGURED');
  const secret=Buffer.from(value,'hex');
  if(secret.length<32)throw routeError(503,'PACKSHIP_QUEUE_CURSOR_SIGNING_NOT_CONFIGURED');
  return secret;
}
function mac(payload:string):Buffer {
  return createHmac('sha256',key()).update(PURPOSE+'\n'+payload,'utf8').digest();
}
const RAW=/^[A-Za-z0-9+/]{8,1020}={0,2}$/;
export function signQueueCursor(raw:string|null):string|null {
  if(raw===null)return null;
  if(!RAW.test(raw)||raw.length>1024)throw routeError(502,'PACKSHIP_QUEUE_RESULT_INVALID');
  return raw+'.'+mac(raw).toString('base64url');
}
export function verifyQueueCursor(signed:string|undefined):string|null {
  key(); // Fail closed if signing secret is not configured, including first-page calls.
  if(signed===undefined)return null;
  if(typeof signed!=='string'||signed.length>1120)throw routeError(400,'PACKSHIP_QUEUE_CURSOR_INVALID');
  const split=signed.lastIndexOf('.');
  if(split<0)throw routeError(400,'PACKSHIP_QUEUE_CURSOR_INVALID');
  const raw=signed.slice(0,split),sig=signed.slice(split+1);
  if(!RAW.test(raw)||raw.length>1024||!/^[A-Za-z0-9_-]{43}$/.test(sig))
    throw routeError(400,'PACKSHIP_QUEUE_CURSOR_INVALID');
  const actual=Buffer.from(sig,'base64url');
  const expected=mac(raw);
  if(actual.length!==expected.length||!timingSafeEqual(actual,expected))
    throw routeError(400,'PACKSHIP_QUEUE_CURSOR_INVALID');
  return raw;
}
