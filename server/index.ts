/**
 * Loopback-only simulation. No provider SDK, payment submission or live credentials.
 * A trusted local test harness pre-registers synthetic principals and fixed intents.
 * The CLI creates no principals, so anonymous ledger reads and payment writes fail.
 */
import http from "node:http";
import { pathToFileURL } from "node:url";
import { piToMicroPi } from "../src/core/amount.ts";

interface FixtureGrant {
  owner: string;
  token: string;
  capMicroPi: number;
  intents: readonly { paymentId: string; amountMicroPi: number }[];
}

export interface PaymentRecord {
  paymentId: string;
  txid?: string;
  amountPi: number;
  memo: string;
  status: "APPROVED" | "COMPLETED";
  mode: "SANDBOX_SIMULATION";
  updatedAt: string;
}

type Principal = { owner: string; cap: number; reserved: number; intents: Map<string,number> };

function validId(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_-]{4,80}$/.test(v);
}

function positive(units: number): boolean {
  return Number.isSafeInteger(units) && units > 0;
}

function principals(grants: readonly FixtureGrant[]): Map<string,Principal> {
  const result = new Map<string, Principal>();
  const seenOwners = new Set<string>();
  const seenIds = new Set<string>();
  for (const {owner, token, capMicroPi, intents} of grants) {
    if (typeof owner !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(owner) || !validId(token) || result.has(token) || !positive(capMicroPi) || seenOwners.has(owner)) {
      throw new Error("Invalid sandbox principal.");
    }
    const bound = new Map<string,number>();
    for (const {paymentId,amountMicroPi} of intents) {
      if (!validId(paymentId) || seenIds.has(paymentId) || !positive(amountMicroPi) || amountMicroPi > capMicroPi) {
        throw new Error("Invalid sandbox intent.");
      }
      bound.set(paymentId, amountMicroPi);
      seenIds.add(paymentId);
    }
    seenOwners.add(owner);
    result.set(token,{owner, cap:capMicroPi, reserved:0, intents:bound});
  }
  return result;
}

/** The fixture accepts a flat JSON object. Validate decimal tokens before any
 * floating-point conversion. Reject repeated names, including escaped aliases. */
async function readIntent(req: http.IncomingMessage): Promise<Record<string,unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 8192) throw new Error("Large body");
    chunks.push(chunk);
  }
  const text = new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)).trim();
  const obj = JSON.parse(text);
  if (!obj || Array.isArray(obj) || typeof obj !== "object") throw new Error("Invalid object");
  // JSON.parse checks the grammar. Inspect the tokens without treating quoted
  // text inside the memo as keys or numbers.
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[^\s,{}:]+/g) ?? [];
  if (tokens.length !== 2 * Object.keys(obj).length) throw new Error("Duplicate field");
  for (let i=0; i<tokens.length; i+=2) {
    const name = JSON.parse(tokens[i]);
    if (!["paymentId","amountPi","txid","memo"].includes(name)) throw new Error("Unknown field");
    if (name === "amountPi") {
      if (typeof obj.amountPi !== "number" || !positive(piToMicroPi(tokens[i+1]))) throw new Error("Invalid amount");
    } else if (typeof obj[name] !== "string") throw new Error("Invalid value");
  }
  return obj;
}


/** In-memory, parsed test data only. Nothing in the HTTP request can install a reply. */
type ProviderFixtures = ReadonlyMap<string, { approve: unknown; complete: unknown }>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Exercise the expected Pi response fields without authenticating or contacting a provider. */
function matchesProviderFixture(
  reply: unknown, owner: string, paymentId: string, amountPi: number, txid?: string
): boolean {
  if (!isObject(reply) || reply.identifier !== paymentId || reply.user_uid !== owner ||
      !Number.isFinite(reply.amount) || reply.amount !== amountPi || amountPi <= 0) return false;
  const {status, transaction} = reply;
  const completing = txid !== undefined;
  if (!isObject(status) || status.cancelled !== false || status.user_cancelled !== false ||
      status.developer_approved !== true || status.developer_completed !== completing ||
      status.transaction_verified !== completing) return false;
  if (!completing) return transaction === null;
  return isObject(transaction) && transaction.verified === true && transaction.txid === txid;
}

export function createTripMeshPiServer(options?: {
  apiKey?: string;
  sandbox?: boolean;
  grants?: readonly FixtureGrant[];
  providerFixtures?: ProviderFixtures;
}) {
  const fixtures = options?.providerFixtures;
  const disabled = Boolean(options?.apiKey || process.env.PI_API_KEY) ||
    (options?.sandbox ?? true) !== true || !["true",undefined].includes(process.env.PI_SANDBOX);
  const users = principals(options?.grants ?? []);
  const ledger = new Map<string, PaymentRecord>();
  const transactions = new Set<string>();
  const stopped = new Set<string>();

  return http.createServer(async (req,res) => {
    function reply(status:number, body:Record<string,unknown>) {
      res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
      res.end(JSON.stringify(body));
    }
    function fail(code:number,error:string) { reply(code,{ok:false,error}); }
    // This fixture has no browser clients. Never grant cross-origin reads or writes.
    if (req.headers?.origin !== undefined || req.method === "OPTIONS") {
      return fail(403,"Browser requests are disabled.");
    }
    if (req.method === "GET" && req.url === "/api/health") {
      return reply(200,{ok:true,service:"tripmesh-pi-fixture",sandbox:!disabled,mode:disabled?"LIVE_PI_API_DISABLED":"SANDBOX_SIMULATION"});
    }
    if (disabled) return fail(503,"Live payment bridge disabled.");
    const authorization = req.headers?.authorization;
    const account = typeof authorization === "string" && authorization.startsWith("Bearer ")
      ? users.get(authorization.slice(7)) : undefined;
    if (!account) return fail(401,"Sandbox access required.");
    if (req.method === "GET" && req.url === "/api/payments") {
      const payments = Array.from(ledger.values()).filter(row=>account.intents.has(row.paymentId) && row.status==="COMPLETED");
      return reply(200,{ok:true,payments});
    }
    const route = /^\/api\/pi\/(approve|complete|incomplete|cancel|failed)$/.exec(req.url ?? "")?.[1];
    if (req.method !== "POST" || !route) return fail(404,"Unknown fixture endpoint.");
    if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
      return fail(415,"JSON required.");
    }
    let body: Record<string,unknown>;
    try { body = await readIntent(req); }
    catch { return fail(400,"Invalid payment input."); }
    const {paymentId,txid,amountPi,memo} = body;
    if (!validId(paymentId) || typeof amountPi !== "number" || !Number.isFinite(amountPi) || amountPi <= 0 ||
        (memo !== undefined && (typeof memo !== "string" || memo.length > 140)) ||
        (route==="approve" && txid !== undefined) ||
        (route==="complete" && !validId(txid)) ||
        (txid !== undefined && !validId(txid))) return fail(400,"Invalid payment details.");
    const units = account.intents.get(paymentId);
    if (!units) return fail(403,"No matching sandbox intent.");
    if (piToMicroPi(amountPi) !== units) return fail(409,"Amount differs from server intent.");
    // No awaits below. Reservation, terminal state and tx uniqueness are updated
    // together, even when two requests finish reading their bodies concurrently.
    const current = ledger.get(paymentId);
    if (stopped.has(paymentId)) return fail(409,"Intent closed.");
    if (route==="failed" || route==="cancel" || route==="incomplete") {
      if (current?.status !== "COMPLETED") {
        stopped.add(paymentId);
        if (current) {
          account.reserved -= units;
          ledger.delete(paymentId);
        }
      }
      return fail(route==="incomplete" && !txid ? 400 : 409,"No payment confirmed.");
    }
    if (current && memo !== undefined && memo !== current.memo) return fail(409,"Conflicting memo.");
    if (route==="approve") {
      if (current?.status==="COMPLETED") return fail(409,"Intent already completed.");
      if (current) return reply(200,{ok:true,idempotent:true,record:current});
      if (units > account.cap - account.reserved) return fail(409,"Sandbox spending cap exceeded.");
      if (fixtures !== undefined &&
          !matchesProviderFixture(fixtures.get(paymentId)?.approve, account.owner, paymentId, amountPi)) {
        return fail(502,"Invalid approval evidence.");
      }
      const record:PaymentRecord={paymentId,amountPi,memo:typeof memo==="string"?memo:"",status:"APPROVED",mode:"SANDBOX_SIMULATION",updatedAt:new Date().toISOString()};
      ledger.set(paymentId,record);
      account.reserved+=units;
      return reply(200,{ok:true,record});
    }
    if (!current || !validId(txid)) return fail(409,"Prior approval and transaction ID required.");
    if (current.status==="COMPLETED" && current.txid===txid) return reply(200,{ok:true,idempotent:true,record:current});
    if (current.status!=="APPROVED" || transactions.has(txid)) return fail(409,"Conflicting transaction.");
    if (fixtures !== undefined &&
        !matchesProviderFixture(fixtures.get(paymentId)?.complete, account.owner, paymentId, amountPi, txid)) {
      return fail(502,"Invalid completion evidence.");
    }
    const record:PaymentRecord={...current,txid,status:"COMPLETED",updatedAt:new Date().toISOString()};
    transactions.add(txid);
    ledger.set(paymentId,record);
    return reply(200,{ok:true,record});
  });
}

/** Retained for existing offline test harnesses that import the original factory name. */
export { createTripMeshPiServer as createPactPiServer };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8787);
  createTripMeshPiServer().listen(port,"127.0.0.1",()=>console.log("Local simulation only. Live payments disabled."));
}
