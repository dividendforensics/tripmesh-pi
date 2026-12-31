/** Offline candidate. Never initialize a wallet or trust a remote "live" flag. */
import { checkPreviewReply } from "./preview-reply.ts";
import { formatPi, piToMicroPi } from "./amount.ts";

export interface PiUser {
  uid: string;
  username: string;
  mode: "SIMULATED_TESTNET_PREVIEW";
}

type PreviewIntent = { paymentId: string; amountPi: number; txid?: string };
type Stage = "approve" | "complete";

export interface PiPaymentCallbacks {
  /** Optional in-memory HTTP fixture. The desktop demo uses no transport. */
  previewExchange?: (stage: Stage, details: Readonly<PreviewIntent>, signal: AbortSignal) => Promise<Response>;
  onStep: (step: "INIT" | "APPROVING" | "SIGNING" | "COMPLETING" | "DONE" | "CANCELLED" | "ERROR", detail: string) => void;
}

export interface PiPaymentResult {
  paymentId: string;
  txid: string;
  amountPi: number;
  mode: "SIMULATED_TESTNET_PREVIEW";
}

export function detectPiBrowser(): boolean {
  return typeof window !== "undefined" &&
    ("Pi" in window || /PiBrowser|Pi\//i.test(globalThis.navigator?.userAgent || ""));
}

/** Creates a local identity only. No auth scopes or incomplete callbacks. */
export async function authenticateWithPi(
  sandbox: boolean,
  _onIncomplete?: (payment: { paymentId: string; txid: string; amountPi: number; memo: string }) => void
): Promise<PiUser> {
  if (sandbox !== true) throw new Error("Live authentication disabled.");
  return {
    uid: "demo-" + crypto.randomUUID(),
    username: "@seoul_pioneer",
    mode: "SIMULATED_TESTNET_PREVIEW"
  };
}

export async function executePiPayment(
  params: {
    amountPi: number;
    expectedMicroPi?: number;
    mode?: "SIMULATED_TESTNET_PREVIEW" | "LIVE_PI_BROWSER";
    memo: string;
    metadata: Record<string,unknown>;
    sandbox: boolean;
    signal?: AbortSignal;
  },
  callbacks: PiPaymentCallbacks
): Promise<PiPaymentResult> {
  const { amountPi, signal, sandbox, mode = "SIMULATED_TESTNET_PREVIEW" } = params;
  const { previewExchange } = callbacks;
  function ensurePreview() {
    if (signal?.aborted) throw new Error("Simulation cancelled.");
    if (sandbox !== true || mode !== "SIMULATED_TESTNET_PREVIEW" || detectPiBrowser()) throw new Error("Live payments disabled. Use the desktop simulation.");
  }
  try {
    ensurePreview();
    if (!Number.isFinite(amountPi) || amountPi <= 0) throw new Error("Invalid preview amount.");
    const units = piToMicroPi(amountPi);
    if (units <= 0 || (params.expectedMicroPi !== undefined && params.expectedMicroPi !== units)) {
      throw new Error("Preview amount does not match the exact input.");
    }
    callbacks.onStep("INIT", "Local simulation of " + formatPi(units) + " π");
    const paymentId = "pi-sim-" + crypto.randomUUID();
    const txid = "tx-sim-" + crypto.randomUUID();
    for (const [step, text] of [
      ["APPROVING","Simulating approval"],
      ["SIGNING","Simulating confirmation"],
      ["COMPLETING","Simulating settlement"]
    ] as const) {
      await new Promise(resolve=>setTimeout(resolve,200));
      ensurePreview();
      callbacks.onStep(step,text);
      ensurePreview();
      if (previewExchange !== undefined) {
        if (step === "APPROVING") await checkPreviewReply("approve", {paymentId,amountPi}, previewExchange, signal);
        if (step === "COMPLETING") await checkPreviewReply("complete", {paymentId,amountPi,txid}, previewExchange, signal);
        ensurePreview();
      }
    }
    ensurePreview();
    callbacks.onStep("DONE","Simulation complete. No Pi moved.");
    return { paymentId, txid, amountPi, mode: "SIMULATED_TESTNET_PREVIEW" };
  } catch (err) {
    callbacks.onStep(signal?.aborted?"CANCELLED":"ERROR","No Pi moved.");
    throw err;
  }
}
