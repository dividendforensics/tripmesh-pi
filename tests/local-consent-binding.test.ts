import { describe, it, expect } from "vitest";
import { issueConsentCard, verifySlyCommitment, evaluateMerchantCharge } from "../src/core/trip-engine";

const sly = {maxBudgetMicroPi:200, dietaryNote:"private-token", mobilityNote:"none", seatPreference:"corner"};
const issue = () => issueConsentCard({approvedCapMicroPi:50,selectedStopIds:["a","b"],cardId:"demo",
  travelerHandle:"visitor",merchantHandle:"merchant",slyData:sly});
describe("local consent snapshot", () => {
  it("separates identical previews and refuses a serialized copy",async()=>{
    const a=await issue(), b=await issue();
    expect(a.slyCommitmentHash).not.toBe(b.slyCommitmentHash);
    const copy=JSON.parse(JSON.stringify(a));
    expect((await verifySlyCommitment(sly,copy)).valid).toBe(false);
    expect(evaluateMerchantCharge(copy,0,1).allowed).toBe(false);
  });
  it.each([
    {approvedCapMicroPi:125},{approvedCapMicroPi:500},{approvedCapMicroPi:2},{cardId:"different"},
    {merchantHandle:"other"},{travelerHandle:"other"},{selectedStopIds:["b","a"]},
    {selectedStopIds:["a,b"]},{issuedAt:"2025-01-01T00:00:00.000Z"}
  ])("rejects altered public terms %# before simulated checkout", async delta => {
    const original = await issue();
    const changed = {...original,...delta};
    expect((await verifySlyCommitment(sly,changed)).valid).toBe(false);
    expect(evaluateMerchantCharge(changed,0,1).allowed).toBe(false);
  });
  it("blocks a cap increase even when the new cap is within the private budget", async () => {
    const card = await issue();
    expect(evaluateMerchantCharge({...card,approvedCapMicroPi:120},0,100).allowed).toBe(false);
  });
  it("the issued snapshot cannot change during or after verification", async () => {
    const card=await issue();
    expect(Object.isFrozen(card)).toBe(true);
    expect(Object.isFrozen(card.selectedStopIds)).toBe(true);
    expect((await verifySlyCommitment(sly,card)).valid).toBe(true);
    expect(evaluateMerchantCharge(card,49,1).allowed).toBe(true);
    expect(evaluateMerchantCharge(card,50,1).allowed).toBe(false);
    expect(JSON.stringify(card)).not.toContain(sly.dietaryNote);
  });
  it("invalid private amounts do not verify by truncation",async()=>{
    expect((await verifySlyCommitment({...sly,maxBudgetMicroPi:200.4},await issue())).valid).toBe(false);
  });
  it("fails closed on a missing digest",async()=>{
    const malformed = {...await issue(),slyCommitmentHash:null as never};
    expect((await verifySlyCommitment(sly,malformed)).valid).toBe(false);
  });
});
