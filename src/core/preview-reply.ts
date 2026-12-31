/** This adapter only consumes injected, in-memory test fixtures. No default transport. */
import {piToMicroPi} from "./amount.ts";

type Intent = Readonly<{ paymentId:string; amountPi:number; txid?:string }>;
type Stage = "approve" | "complete";
type Exchange = (stage:Stage, details:Intent, signal:AbortSignal) => Promise<Response>;
const invalid = () => new Error("Invalid preview response.");
const limit = 16 * 1024;
const fields = new Set(["mode","status","paymentId","amountPi","txid","memo","updatedAt"]);

async function decode(reply:Response, signal:AbortSignal):Promise<string> {
  if (!reply.body || reply.redirected || reply.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw invalid();
  }
  const reader = reply.body.getReader();
  const cancel = () => { void reader.cancel().catch(()=>{}); };
  signal.addEventListener("abort",cancel,{once:true});
  try {
    const decoder = new TextDecoder("utf-8",{fatal:true});
    let size=0, text="";
    while (!signal.aborted) {
      const {value,done}=await reader.read();
      if (done && !signal.aborted) return text+decoder.decode();
      if (!value || (size+=value.byteLength)>limit) throw invalid();
      text+=decoder.decode(value,{stream:true});
    }
    throw invalid();
  } catch {
    cancel();
    throw invalid();
  } finally {
    signal.removeEventListener("abort",cancel);
    reader.releaseLock();
  }
}

function validate(text:string, stage:Stage, intent:Intent):void {
  // The only allowed objects are the envelope and its single, flat record.
  // Count key tokens before accepting JSON.parse's last-wins representation.
  const obj = JSON.parse(text);
  const row = obj?.record;
  if (obj?.ok!==true || !row || typeof row!=="object" || Array.isArray(row) ||
      Object.keys(obj).some(k=>!["ok","record","idempotent"].includes(k)) ||
      ("idempotent" in obj && typeof obj.idempotent!=="boolean") ||
      Object.keys(row).some(k=>!fields.has(k)) ||
      ("memo" in row && typeof row.memo!=="string") ||
      ("updatedAt" in row && typeof row.updatedAt!=="string") ||
      row.mode!=="SANDBOX_SIMULATION" || row.status!==(stage==="approve"?"APPROVED":"COMPLETED") ||
      row.paymentId!==intent.paymentId || row.amountPi!==intent.amountPi || row.txid!==intent.txid) throw invalid();

  // The parsed number alone cannot tell whether a long fraction was rounded.
  // A quoted string token, including punctuation in the memo, is always atomic.
  let count=0, exact=false;
  for (const match of text.matchAll(/"(?:\\.|[^"\\])*"\s*(:)?/g)) {
    if (!match[1]) continue;
    count++;
    if (JSON.parse(match[0].slice(0,-1))==="amountPi") {
      const raw=text.slice(match.index!+match[0].length).match(/^\s*([^,}\s]+)/)?.[1];
      exact=!!raw && piToMicroPi(raw)===piToMicroPi(intent.amountPi);
    }
  }
  if (!exact || count!==Object.keys(obj).length+Object.keys(row).length) throw invalid();
}

export async function checkPreviewReply(stage:Stage,details:Intent,exchange:Exchange,signal?:AbortSignal) {
  const local=new AbortController();
  const abort=()=>local.abort();
  if (signal?.aborted) throw new Error("Simulation cancelled.");
  signal?.addEventListener("abort",abort,{once:true});
  const timer=setTimeout(abort,3000);
  const stopped=new Promise<never>((_,reject)=>{
    local.signal.addEventListener("abort",()=>reject(new Error(signal?.aborted?"Simulation cancelled.":"Preview transport timed out.")),{once:true});
  });
  async function inspect() {
    let response:Response;
    try {
      response=await exchange(stage,Object.freeze(details),local.signal);
    } catch {
      throw new Error("Preview transport failed.");
    }
    if (!(response instanceof Response) || local.signal.aborted) throw invalid();
    if (!response.ok || response.status!==200) throw new Error("Preview "+stage+" failed with HTTP "+response.status);
    try {
      validate(await decode(response,local.signal),stage,details);
    } catch {
      throw invalid();
    }
  }
  try { await Promise.race([inspect(),stopped]); }
  finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort",abort);
  }
}
