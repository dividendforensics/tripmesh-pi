import { expect, it } from "vitest";
import { formatPi, piToMicroPi } from "../src/core/amount";
import { executePiPayment } from "../src/core/pi-sdk";

it("uses the same micro-Pi amount in preview and ledger without rounding", () => {
  for (const value of ["0.000001", "5.000009", "0.010001", "10000.12", "9007199254.000002"]) {
    const amount = piToMicroPi(value);
    expect(formatPi(amount)).toEqual(value);
    expect(piToMicroPi(amount / 1_000_000)).toEqual(amount);
  }
  for (const invalid of [" 3", "+3", "1e1", "00", "0x20", "1.0000001", "9007199254.740992", "", "1,200"]) {
    expect(() => piToMicroPi(invalid)).toThrow();
  }
});

it("cannot emit DONE or return evidence if cancelled while approving", async () => {
  const events: string[] = [];
  const controller = new AbortController();
  const operation = executePiPayment(
    {amountPi:1, sandbox:true, signal:controller.signal, memo:"demo", metadata:{}},
    {onStep:step => { events.push(step); if (step === "APPROVING") controller.abort(); }}
  );
  await expect(operation).rejects.toThrow(/cancelled/i);
  expect(events).toEqual(["INIT","APPROVING","CANCELLED"]);
});

import { evaluateMerchantCharge, issueConsentCard } from "../src/core/trip-engine";

it("permits exactly the remaining cap and blocks the next micro-Pi", async () => {
  const card = await issueConsentCard({cardId:"card",travelerHandle:"traveler",merchantHandle:"merchant",
    approvedCapMicroPi:2,selectedStopIds:["demo"],
    slyData:{maxBudgetMicroPi:2,dietaryNote:"",mobilityNote:"",seatPreference:""}});
  expect(evaluateMerchantCharge(card,1,1).allowed).toBe(true);
  expect(evaluateMerchantCharge(card,2,1).allowed).toBe(false);
  expect(evaluateMerchantCharge(card,1.5,1).allowed).toBe(false);
});

it("rejects a mismatch between the displayed units and the checkout amount",async()=>{
  const events: string[] = [];
  await expect(executePiPayment(
    {amountPi:2,expectedMicroPi:1_999_999,memo:"demo",metadata:{},sandbox:true},
    {onStep:step=>events.push(step)}
  )).rejects.toThrow();
  expect(events).toEqual(["ERROR"]);
});
