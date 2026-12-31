import assert from "node:assert/strict";
import test from "node:test";
import { Readable } from "node:stream";
import { createPactPiServer } from "../server/index.ts";
import { executePiPayment } from "../src/core/pi-sdk.ts";

const intent = { paymentId: "sample-1", amountPi: 1.000001 };
const complete = { ...intent, txid: "sample-tx" };
const grants = [{
  owner: "alice", token: "sample-fixture", capMicroPi: 1_000_001,
  intents: [{paymentId: intent.paymentId, amountMicroPi: 1_000_001}]
}];

function request(server, action, data, headers = {}) {
  const body = data === undefined ? [] : [Buffer.from(JSON.stringify(data))];
  const req = Readable.from(body);
  req.method = data === undefined ? "GET" : "POST";
  req.url = action.startsWith("/") ? action : "/api/pi/" + action;
  req.headers = {"content-type":"application/json", authorization:"Bearer sample-fixture", ...headers};
  return new Promise(resolve => {
    let code, sent;
    server.emit("request",req,{
      writeHead(status, h) { code = status; sent = h; },
      end(s) { resolve({code, headers:sent, body:JSON.parse(s)}); }
    });
  });
}

const params = {amountPi: 1.000001, sandbox: true, memo:"fixture", metadata:{}};
function success(stage, details) {
  return Response.json({ok:true, record:{...details, mode:"SANDBOX_SIMULATION",
    status:stage === "approve" ? "APPROVED" : "COMPLETED"}});
}

test("explicit LIVE_PI_BROWSER cannot silently become a desktop simulation", async () => {
  const steps = [];
  await assert.rejects(executePiPayment({...params, mode:"LIVE_PI_BROWSER"}, {
    onStep:step=>steps.push(step),
    previewExchange:async()=>assert.fail("No exchange in live mode")
  }), /disabled/i);
  assert.deepEqual(steps, ["ERROR"]);
});

for (const target of ["approve","complete"]) {
  for (const [failure, reply, reason] of [
    ["HTTP 500", () => new Response('{"ok":true}', {status:500}), /500/],
    ["network failure", () => {throw new Error("simulated transport error")}, /transport/],
    ["wrong amount", (stage,d) => success(stage,{...d,amountPi:1}), /response/i]
  ]) {
    test("executePiPayment stops at " + target + " on " + failure, async () => {
      const steps=[], calls=[];
      await assert.rejects(executePiPayment(params,{
        onStep:step=>steps.push(step),
        previewExchange:async(stage, details)=>{
          calls.push(stage);
          return stage === target ? reply(stage,details) : success(stage,details);
        }
      }),reason);
      assert.deepEqual(calls,target==="approve"?["approve"]:["approve","complete"]);
      assert.equal(steps.at(-1),"ERROR");
      assert.equal(steps.includes("DONE"),false);
      if (target==="approve") assert.equal(steps.includes("SIGNING"),false);
    });
  }
}

test("matching synthetic approval and completion stay labeled as a simulation",async()=>{
  const calls=[];
  const result=await executePiPayment(params,{
    onStep:()=>{},
    previewExchange:async(stage,d)=>{calls.push(stage);return success(stage,d);}
  });
  assert.deepEqual(calls,["approve","complete"]);
  assert.equal(result.mode,"SIMULATED_TESTNET_PREVIEW");
});

test("server identifies its project and rejects browser origins before ledger access",async()=>{
  const server=createPactPiServer({grants});
  assert.equal((await request(server,"/api/health")).body.service,"tripmesh-pi-fixture");
  for (const origin of ["https://untrusted.invalid","null","http://127.0.0.1:5173"]) {
    const result=await request(server,"approve",intent,{origin});
    assert.equal(result.code,403);
    assert.equal(Object.keys(result.headers).some(k=>k.toLowerCase()==="access-control-allow-origin"),false);
  }
  assert.equal((await request(server,"complete",complete)).code,409);
  assert.equal((await request(server,"approve",intent,{authorization:""})).code,401);
  assert.equal((await request(server,"incomplete",intent)).code,400);
  assert.deepEqual((await request(server,"/api/payments")).body.payments,[]);
});

function evidence(completed) {
  return {
    identifier:intent.paymentId, user_uid:"alice", amount:intent.amountPi,
    status:{developer_approved:true,developer_completed:completed,transaction_verified:completed,
      cancelled:false,user_cancelled:false},
    transaction: completed ? {txid:complete.txid,verified:true} : null
  };
}
function withEvidence(approve, complete) {
  return createPactPiServer({grants,providerFixtures:new Map([[intent.paymentId,{approve,complete}]])});
}

test("invalid provider approval cannot reserve funds or enable a completion",async()=>{
  const good=evidence(false);
  for (const bad of [
    null, {}, {...good,identifier:"sample-2"}, {...good,user_uid:"bob"},
    {...good,status:{...good.status,developer_approved:false}}, {...good,status:{...good.status,cancelled:true}},
    ...[NaN,Infinity,0,-1,1,1.0000011,"1.000001"].map(amount=>({...good,amount}))
  ]) {
    const s=withEvidence(bad,evidence(true));
    assert.equal((await request(s,"approve",intent)).code,502);
    assert.equal((await request(s,"complete",complete)).code,409);
    assert.deepEqual((await request(s,"/api/payments")).body.payments,[]);
  }
});

test("invalid completion never appears in the ledger",async()=>{
  const good=evidence(true);
  for (const bad of [
    undefined, {...good,identifier:"sample-2"}, {...good,amount:2}, {...good,user_uid:"bob"},
    {...good,transaction:{txid:"other-tx",verified:true}},
    {...good,transaction:{txid:complete.txid,verified:false}},
    {...good,status:{...good.status,transaction_verified:false}},
    {...good,status:{...good.status,user_cancelled:true}}, evidence(false)
  ]) {
    const s=withEvidence(evidence(false),bad);
    assert.equal((await request(s,"approve",intent)).code,200);
    assert.equal((await request(s,"complete",complete)).code,502);
    assert.deepEqual((await request(s,"/api/payments")).body.payments,[]);
  }
});

test("matching provider fixtures still require approval and cannot authorize a live bridge",async()=>{
  const s=withEvidence(evidence(false),evidence(true));
  assert.equal((await request(s,"complete",complete)).code,409);
  assert.equal((await request(s,"approve",intent)).code,200);
  const result=await request(s,"complete",complete);
  assert.equal(result.code,200);
  assert.equal(result.body.record.mode,"SANDBOX_SIMULATION");
  const disabled=createPactPiServer({grants,sandbox:false,providerFixtures:new Map()});
  assert.equal((await request(disabled,"approve",intent)).code,503);
});

import {evaluateMerchantCharge,issueConsentCard} from "../src/core/trip-engine.ts";
test("each cap, spend and charge must be finite and exact even at integer limits",async()=>{
  const check=(approvedCapMicroPi,spent,charge)=>evaluateMerchantCharge({approvedCapMicroPi},spent,charge);
  for(const x of [NaN, Infinity, -Infinity, 1.2, -1, "3", null, Number.MAX_SAFE_INTEGER+1]) {
    for(const r of [check(x,0,1),check(10,x,1),check(10,0,x)]) {
      assert.equal(r.allowed,false);
      assert.equal(r.remainingCapMicroPi,0);
      assert.match(r.reason,/INVALID_AMOUNT/);
    }
  }
  const card=await issueConsentCard({approvedCapMicroPi:Number.MAX_SAFE_INTEGER,travelerHandle:"a",merchantHandle:"b",
    selectedStopIds:["x"],slyData:{maxBudgetMicroPi:Number.MAX_SAFE_INTEGER,dietaryNote:"",mobilityNote:"",seatPreference:""}});
  assert.equal(evaluateMerchantCharge(card,Number.MAX_SAFE_INTEGER-1,1).allowed,true);
  assert.equal(evaluateMerchantCharge(card,Number.MAX_SAFE_INTEGER-1,2).allowed,false);
  assert.equal(check(Number.MAX_SAFE_INTEGER,Number.MAX_SAFE_INTEGER-1,1).allowed,false);
});
