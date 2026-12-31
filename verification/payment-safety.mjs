import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { createPactPiServer } from "../server/index.ts";
import { executePiPayment, authenticateWithPi } from "../src/core/pi-sdk.ts";

const alice = "fixture-alice-only";
const bob = "fixture-bob-only";
const grants = [
  { owner: "alice", token: alice, capMicroPi: 3000000, intents: [
    { paymentId:"pay-a", amountMicroPi: 2000000 },
    { paymentId:"pay-b", amountMicroPi: 2000000 },
    { paymentId:"pay-c", amountMicroPi: 1000000 },
    { paymentId:"pay-d", amountMicroPi: 1 },
    { paymentId:"pay-e", amountMicroPi: 1000001 },
  ] },
  { owner: "bob", token: bob, capMicroPi: 2000000, intents: [{ paymentId:"pay-f", amountMicroPi: 2000000 }] }
];
const open = (options = {}) => createPactPiServer({apiKey:"",sandbox:true,grants,...options});
const a = {paymentId:"pay-a", amountPi:2};
const tx = {...a, txid:"alpha-tx"};
function send(server, path, data, token = alice) {
  return new Promise((resolve) => {
    const body = typeof data === "string" ? data : JSON.stringify(data);
    const req = Readable.from(body === undefined ? [] : [Buffer.from(body)]);
    req.method = body === undefined ? "GET" : "POST";
    req.url = path.startsWith("/") ? path : "/api/pi/"+path;
    req.headers = {"content-type":"application/json",...(token ? {authorization:"Bearer "+token} : {})};
    let status;
    server.emit("request",req,{writeHead(n) {status=n;},end(s) {resolve({status,...JSON.parse(s)});}});
  });
}
test("P0-01 No anonymous or cross-owner access to intents and ledger",async()=>{
  const s=open();
  assert.equal((await send(s,"approve",a,"")).status,401);
  assert.equal((await send(s,"approve",a,bob)).status,403);
  assert.equal((await send(s,"approve",a)).status,200);
  assert.equal((await send(s,"complete",tx,bob)).status,403);
  assert.equal((await send(s,"/api/payments",undefined,"")).status,401);
  assert.deepEqual((await send(s,"/api/payments",undefined,bob)).payments,[]);
  assert.equal((await send(open({grants:[]}),"approve",a)).status,401);
});
test("P0-02 Positive exact amounts only, including raw decimal precision",async()=>{
  const s=open();
  for(const amountPi of [1e-7,0.0000009,1.0000001,0,-1,null,true,"2","0x2",1e25]){
    assert.equal((await send(s,"approve",{...a,amountPi})).status,400,String(amountPi));
  }
  for (const raw of ['{"paymentId":"pay-a","amountPi":2.00000000000000001}',
    '{"paymentId":"pay-a","amountPi":2e0}','{"paymentId":"pay-a","amountPi":0,"amountPi":2}',
    '{"paymentId":"pay-a","amountPi":1,"\u005cu0061mountPi":2}', '{"paymentId":1,"amountPi":2}', '[]','null','{']) {
    assert.equal((await send(s,"approve",raw)).status,400,raw);
  }
  assert.equal((await send(s,"approve",{paymentId:"pay-d",amountPi:0.000001})).status,200);
  assert.equal((await send(s,"approve",{paymentId:"pay-e",amountPi:1.000001})).status,200);
});
test("P0-03 Server-controlled intent, amount and cumulative cap under concurrent requests",async()=>{
  const s=open();
  assert.equal((await send(s,"approve",{...a,amountPi:1})).status,409);
  assert.equal((await send(s,"approve",{...a,owner:"alice",capMicroPi:1e9})).status,400);
  const res=await Promise.all([send(s,"approve",a),send(s,"approve",{...a,paymentId:"pay-b"})]);
  assert.deepEqual(res.map(x=>x.status).sort(),[200,409]);
  assert.equal((await send(s,"approve",{paymentId:"pay-c",amountPi:1})).status,200);
  assert.equal((await send(s,"approve",{paymentId:"pay-d",amountPi:0.000001})).status,409);
});
test("P0-04 Matching replay is idempotent, changed transaction or reused id cannot settle",async()=>{
  const s=open();
  assert.equal((await send(s,"approve",a)).status,200);
  assert.equal((await send(s,"approve",a)).idempotent,true);
  assert.equal((await send(s,"complete",tx)).status,200);
  assert.equal((await send(s,"complete",tx)).idempotent,true);
  assert.equal((await send(s,"complete",{...tx,txid:"beta-tx"})).status,409);
  const b={...a,paymentId:"pay-f"};
  assert.equal((await send(s,"approve",b,bob)).status,200);
  assert.equal((await send(s,"complete",{...b,txid:tx.txid},bob)).status,409);
  assert.equal((await send(s,"/api/payments")).payments.length,1);
});
for (const event of ["incomplete","cancel","failed"]) {
  test("P0-05 "+event+" never generates success or receipt even on late completion",async()=>{
    const s=open();
    assert.equal((await send(s,"approve",a)).status,200);
    const failure=await send(s,event,tx);
    assert.equal(failure.ok,false);
    assert.equal(failure.record,undefined);
    assert.equal((await send(s,"complete",tx)).ok,false);
    assert.deepEqual((await send(s,"/api/payments")).payments,[]);
  });
}
test("P0-06 No txid, no prior approval or live switch can never succeed",async()=>{
  const s=open();
  assert.equal((await send(s,"complete",tx)).ok,false);
  assert.equal((await send(s,"approve",a)).ok,true);
  for (const txid of [null,undefined,"","    ",1234,["abcd"]]) {
    assert.equal((await send(s,"complete",{...a,txid})).ok,false);
  }
  assert.deepEqual((await send(s,"/api/payments")).payments,[]);
  assert.equal((await send(open({sandbox:false}),"approve",a)).status,503);
  assert.equal((await send(open({apiKey:"fake-local-only"}),"approve",a)).status,503);
});
const params = {amountPi:1,memo:"demo",metadata:{},sandbox:true};
test("P0-07 Browser and SDK never reach network, even with a fake live response",async()=>{
  const oldWindow=globalThis.window, original=globalThis.fetch;
  const navigator=Object.getOwnPropertyDescriptor(globalThis,"navigator");
  let calls=0;
  const steps=[];
  try {
    Object.defineProperty(globalThis,"navigator",{value:{userAgent:"PiBrowser"},configurable:true});
    globalThis.window={Pi:{
      init(){calls++;},async authenticate(_s,cb){calls++;await cb({identifier:"pay-a",amount:2,transaction:{txid:"alpha-tx"}});return {user:{uid:"local",username:"local"}};},
      createPayment(_d,cb){calls++;cb.onCancel("pay-a");}
    }};
    globalThis.fetch=async()=>{calls++;return new Response(JSON.stringify({mode:"LIVE_PI_API",ok:true}));};
    await authenticateWithPi(true,()=>{calls++});
    await assert.rejects(executePiPayment(params,{onStep:s=>steps.push(s)}));
    assert.equal(calls,0);
    assert.equal(steps.includes("DONE"),false);
  } finally {
    if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
    if(navigator)Object.defineProperty(globalThis,"navigator",navigator);else delete globalThis.navigator;
    globalThis.fetch=original;
  }
});
test("P0-08 Preview rejects invalid amounts, live mode and cancellation without DONE",async()=>{
  const steps=[],cb={onStep:s=>steps.push(s)};
  for(const x of [{amountPi:0.0000001},{amountPi:1.0000009},{sandbox:false},{signal:AbortSignal.abort()}]){
    await assert.rejects(executePiPayment({...params,...x},cb));
  }
  assert.equal(steps.includes("DONE"),false);
});
test("P0-09 Explicit preview returns only a local, clearly labeled simulation",async()=>{
  const original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async()=>{calls++;throw new Error("network disabled");};
  try {
    const r=await executePiPayment({...params,amountPi:0.000001},{onStep:()=>{}});
    assert.equal(r.mode,"SIMULATED_TESTNET_PREVIEW");
    assert.equal(r.amountPi,0.000001);
    assert.ok(r.txid&&r.paymentId);
    assert.equal(calls,0);
  }finally{globalThis.fetch=original;}
});
