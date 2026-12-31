import assert from "node:assert/strict";
import test from "node:test";
import { executePiPayment, authenticateWithPi } from "../src/core/pi-sdk.ts";
import { createPactPiServer } from "../server/index.ts";
import { Readable } from "node:stream";

const wait = () => new Promise(resolve => setImmediate(resolve));
function fakeBrowser(pi, run) {
  const origWindow = globalThis.window;
  const origFetch = globalThis.fetch;
  const ua = Object.getOwnPropertyDescriptor(globalThis,'navigator');
  globalThis.window = { Pi: pi, location: {hostname: "mock.invalid"} };
  Object.defineProperty(globalThis,"navigator",{value:{userAgent:"PiBrowser"},configurable:true});
  return Promise.resolve().then(run).finally(() => {
    if (origWindow === undefined) delete globalThis.window; else globalThis.window = origWindow;
    globalThis.fetch = origFetch;
    if(ua)Object.defineProperty(globalThis,"navigator",ua);else delete globalThis.navigator;
  });
}

function mockRequest(server, url, method, payload) {
  return new Promise((resolve) => {
    const req = Readable.from(payload === undefined ? [] : [Buffer.from(JSON.stringify(payload))]);
    req.url = url; req.method = method;
    req.headers = {"content-type":"application/json",authorization:"Bearer mock-test-only"};
    let status;
    const res = {
      writeHead(code) {status=code;},
      end(body) {resolve({status,body:JSON.parse(body||"{}")});}
    };
    server.emit("request",req,res);
  });
}

test("Pi Browser's failed backend cannot become a successful LIVE payment", async () => {
  let called = 0;
  const steps=[];
  await fakeBrowser({ createPayment(_data,cbs) {called++;void cbs.onReadyForServerApproval("mock-payment").then(() => cbs.onReadyForServerCompletion("mock-payment","mock-transaction"))} },
  async () => {
    globalThis.fetch=async () => new Response('{"ok":false}',{status:503});
    await assert.rejects(executePiPayment({amountPi:1,memo:"mock",metadata:{},sandbox:true},{onStep:s=>steps.push(s)}));
    await wait();
    assert.equal(steps.includes("DONE"), false);
    assert.equal(called,0,"Backend must be validated before wallet request");
  });
});

test("missing transaction ID is never marked recovered in a real Pi Browser", async () => {
  let recovered=0;let calls=0;
  await fakeBrowser({init(){}, async authenticate(_scopes, cb){await cb({identifier:"mock-payment",amount:2});return {user:{uid:"fake",username:"fake"},accessToken:"not-a-token"};}},
    async()=>{globalThis.fetch=async()=>{calls++;throw new Error("must not contact provider")};
      await authenticateWithPi(true,()=>{recovered++}); assert.equal(recovered,0);assert.equal(calls,0);});
});

test("live bridge without verified intent/authenticated user is disabled; no outbound calls",async()=>{
  const server=createPactPiServer({apiKey:"synthetic-not-real",sandbox:true});
  const orig=globalThis.fetch;let calls=0;
  globalThis.fetch=async()=>{calls++;return new Response("{}",{status:200})};
  try{
    const health=await mockRequest(server,"/api/health","GET");
    assert.notEqual(health.body.mode,"LIVE_PI_API");
    const approve=await mockRequest(server,"/api/pi/approve","POST",{paymentId:"mock-1",amountPi:3});
    assert.equal(approve.status,503);
    assert.equal(calls,0);
  }finally{globalThis.fetch=orig}
});

test("sandbox payment records fail closed on missing txid/nonpositive amount/conflicting replay",async()=>{
  const server=createPactPiServer({apiKey:"",sandbox:true,grants:[{
    owner:"mock-user",token:"mock-test-only",capMicroPi:9_000_000,
    intents:["mock-1","mock-2","mock-3"].map(paymentId=>({paymentId,amountMicroPi:3_000_000}))
  }]});
  assert.equal((await mockRequest(server,"/api/pi/incomplete","POST",{paymentId:"mock-1",amountPi:3})).status,400);
  assert.equal((await mockRequest(server,"/api/pi/approve","POST",{paymentId:"mock-2",amountPi:-3})).status,400);
  const ap=await mockRequest(server,"/api/pi/approve","POST",{paymentId:"mock-3",amountPi:3});
  assert.equal(ap.status,200);
  assert.equal((await mockRequest(server,"/api/pi/complete","POST",{paymentId:"mock-3",amountPi:4,txid:"mock-tx"})).status,409);
  const cp=await mockRequest(server,"/api/pi/complete","POST",{paymentId:"mock-3",amountPi:3,txid:"mock-tx"});
  assert.equal(cp.status,200);
  assert.equal((await mockRequest(server,"/api/pi/complete","POST",{paymentId:"mock-3",amountPi:3,txid:"different-tx"})).status,409);
});
import {evaluateMerchantCharge,issueConsentCard,optimizeItinerary} from "../src/core/trip-engine.ts";
test("invalid or unsafe budget/spent cannot bypass charge cap",async()=>{
  for(const spent of [NaN,Infinity,-1,1.9,Number.MAX_SAFE_INTEGER+1]) assert.equal(evaluateMerchantCharge({approvedCapMicroPi:10},spent,20).allowed,false);
  for(const cap of [NaN,Infinity,-1,1.9,Number.MAX_SAFE_INTEGER+1]) assert.equal(evaluateMerchantCharge({approvedCapMicroPi:cap},0,20).allowed,false);
  const card=await issueConsentCard({approvedCapMicroPi:10,travelerHandle:"a",merchantHandle:"b",selectedStopIds:["x"],
    slyData:{maxBudgetMicroPi:10,dietaryNote:"",mobilityNote:"",seatPreference:""}});
  assert.equal(evaluateMerchantCharge(card,2,8).allowed,true);
  assert.equal(evaluateMerchantCharge({approvedCapMicroPi:10},2,8).allowed,false);
});
test("public consent cap may not exceed private authorized budget",async()=>{
  await assert.rejects(issueConsentCard({travelerHandle:"a",merchantHandle:"b",approvedCapMicroPi:11,selectedStopIds:[],slyData:{maxBudgetMicroPi:10,dietaryNote:"",mobilityNote:"",seatPreference:""}}));
});
test("optimizer suffix upper bound handles negative and invalid joy",()=>{
  const make=(id,cost,joy)=>({id,name:id,district:"d",costMicroPi:cost,minutes:0,joyScore:joy,tags:[]});
  assert.deepEqual(optimizeItinerary([make("tempting",1,1),make("better",1,5),make("negative",0,-100)],1,0).stops.map(x=>x.id),["better"]);
});
