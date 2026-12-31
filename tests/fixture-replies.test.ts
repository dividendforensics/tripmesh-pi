import {expect,it,vi,afterEach,beforeEach} from "vitest";
import {executePiPayment} from "../src/core/pi-sdk";
type Step="approve"|"complete";
const request={amountPi:1.25,expectedMicroPi:1250000,sandbox:true,memo:"fixture",metadata:{}};
const headers={"content-type":"application/json; charset=utf-8"};
const pending="__stall__";
function mutate(target:Step,change:(json:string)=>string,status=200,kind="application/json",signal?:AbortSignal){
  const calls:string[]=[],steps:string[]=[];
  const result=executePiPayment({...request,signal},{
    onStep:s=>steps.push(s),
    previewExchange:async(stage,details)=>{
      calls.push(stage);
      const good=JSON.stringify({ok:true,record:{...details,status:stage==="approve"?"APPROVED":"COMPLETED",mode:"SANDBOX_SIMULATION"}});
      if(stage!==target)return new Response(good,{headers});
      const body=change(good);
      if(body===pending)return new Promise<Response>(()=>{});
      return new Response(body,{status,headers:{"content-type":kind}});
    }
  }).then(()=>true,()=>false);
  return {steps,calls,result};
}
beforeEach(()=>vi.useFakeTimers());
afterEach(()=>vi.useRealTimers());
const invalid:Array<[string,(x:string)=>string,number?,string?]>=[
 ["contradictory top-level ok",j=>'{"ok":false,'+j.slice(1)],
 ["escaped duplicate status",j=>j.replace('"status":','"st\\u0061tus":"CANCELLED","status":')],
 ["fraction beyond accepted precision",j=>j.replace('"amountPi":1.25','"amountPi":1.250000000000000001')],
 ["conflicting payment IDs",j=>j.replace('"paymentId":','"paymentId":"other","paymentId":')],
 ["explicit cancellation",j=>j.replace('"record":{','"record":{"cancelled":true,')],
 ["pending flag",j=>'{"pending":true,'+j.slice(1)],
 ["pending status code",j=>j,202],
 ["partial response",j=>j,206],
 ["non JSON",j=>j,200,"text/plain"],
 ["malformed idempotency marker",j=>'{"idempotent":"false",'+j.slice(1)],
 ["excessive data",j=>j.replace('"record":{','"record":{"memo":"'+('a'.repeat(30000))+'",')]
];
for (const stage of ["approve","complete"] as const) {
  it.each(invalid)(stage+" refuses %s",async(_label,modify,status,kind)=>{
    const q=mutate(stage,modify,status,kind);
    await vi.advanceTimersByTimeAsync(6000);
    expect(await q.result).toBe(false);
    expect(q.steps).not.toContain("DONE");
    expect(q.steps.at(-1)).toBe("ERROR");
    expect(q.calls).toEqual(stage==="approve"?["approve"]:["approve","complete"]);
  });
  it(stage+" accepts a valid replay marker with quoted punctuation and UTF-8",async()=>{
    const q=mutate(stage,j=>j.replace('"ok":true','"ok":true,"idempotent":true')
      .replace('"record":{','"record":{"memo":'+JSON.stringify('예제, {"ok":false,"amountPi":5}')+',"updatedAt":"2026-12-30T11:22:33Z",'));
    await vi.advanceTimersByTimeAsync(1200);
    expect(await q.result).toBe(true);
    expect(q.steps.at(-1)).toBe("DONE");
    expect(q.calls).toEqual(["approve","complete"]);
  });
  it(stage+" cancellation unblocks a stalled fixture without claiming success",async()=>{
    const controller=new AbortController();
    const q=mutate(stage,()=>pending,200,"application/json",controller.signal);
    await vi.advanceTimersByTimeAsync(700);
    controller.abort();
    await vi.advanceTimersByTimeAsync(10);
    expect(q.steps.at(-1)).toBe("CANCELLED");
    expect(await q.result).toBe(false);
    expect(q.steps).not.toContain("DONE");
    expect(vi.getTimerCount()).toBe(0);
  });
  it(stage+" timeout stops without a retry",async()=>{
    const q=mutate(stage,()=>pending);
    await vi.advanceTimersByTimeAsync(6000);
    expect(q.steps.at(-1)).toBe("ERROR");
    expect(await q.result).toBe(false);
    expect(q.calls).toEqual(stage==="approve"?["approve"]:["approve","complete"]);
    expect(vi.getTimerCount()).toBe(0);
  });
}
