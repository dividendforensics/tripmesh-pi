import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import {
  evaluateMerchantCharge,
  issueConsentCard,
  optimizeItinerary,
  piToMicroPi,
  SEOUL_CATALOG,
  verifySlyCommitment
} from "../src/core/trip-engine";

describe("TripMesh Pi — Optimizer, Privacy Commitment & Over-Cap Guard", () => {
  it("never violates budget or time constraints across 200 fuzzed inputs", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 50_000_000 }),
        fc.integer({ min: 0, max: 600 }),
        (budget, minutes) => {
          const plan = optimizeItinerary(SEOUL_CATALOG, budget, minutes);
          const sumCost = plan.stops.reduce((a, s) => a + s.costMicroPi, 0);
          const sumTime = plan.stops.reduce((a, s) => a + s.minutes, 0);
          return sumCost === plan.totalCostMicroPi && sumTime === plan.totalMinutes && sumCost <= budget && sumTime <= minutes;
        }
      ),
      { numRuns: 200 }
    );
  });

  it("blocks merchant over-cap attacks and keeps raw sly_data out of public cards", async () => {
    const sly = {
      maxBudgetMicroPi: piToMicroPi(25),
      dietaryNote: "Strict peanut allergy + vegetarian",
      mobilityNote: "Wheelchair step-free access required",
      seatPreference: "Quiet corner table"
    };
    const card = await issueConsentCard({
      travelerHandle: "@seoul_traveler",
      merchantHandle: "@harbor_stay",
      approvedCapMicroPi: piToMicroPi(18),
      selectedStopIds: ["bukchon", "hangang"],
      slyData: sly
    });

    const pubJson = JSON.stringify(card);
    expect(pubJson).not.toContain("peanut");
    expect(pubJson).not.toContain("Wheelchair");

    const okVerify = await verifySlyCommitment(sly, card);
    expect(okVerify.valid).toBe(true);

    const badVerify = await verifySlyCommitment({ ...sly, dietaryNote: "No restrictions" }, card);
    expect(badVerify.valid).toBe(false);

    const validCharge = evaluateMerchantCharge(card, 0, piToMicroPi(12));
    expect(validCharge.allowed).toBe(true);

    const attackCharge = evaluateMerchantCharge(card, piToMicroPi(12), piToMicroPi(20));
    expect(attackCharge.allowed).toBe(false);
    expect(attackCharge.reason).toContain("CAP_EXCEEDED");
  });
});
