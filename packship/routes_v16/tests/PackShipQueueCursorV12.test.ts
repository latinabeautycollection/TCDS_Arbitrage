import { signQueueCursor, verifyQueueCursor } from '../src/domains/packShip/http/packShipQueueCursor';
const SECRET='11'.repeat(32);
describe('PS-Q01 HMAC queue cursor',()=>{
  beforeEach(()=>{process.env.PACKSHIP_QUEUE_CURSOR_HMAC_KEY=SECRET;});
  afterEach(()=>{delete process.env.PACKSHIP_QUEUE_CURSOR_HMAC_KEY;});
  it('round trips and prevents tampering',()=>{
    const raw=Buffer.from(JSON.stringify({v:1,scope:'mine',issuedAt:'2026-12-02T00:00:00Z'})).toString('base64');
    const signed=signQueueCursor(raw)!;
    expect(verifyQueueCursor(signed)).toBe(raw);
    expect(()=>verifyQueueCursor(signed.slice(0,-1)+(signed.at(-1)==='A'?'B':'A'))).toThrow();
  });
  it('fails closed without secret',()=>{
    delete process.env.PACKSHIP_QUEUE_CURSOR_HMAC_KEY;
    expect(()=>verifyQueueCursor(undefined)).toThrow();
  });
});
