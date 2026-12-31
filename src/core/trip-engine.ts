/**
 * TripMesh Pi Core Engine — Exact DP Itinerary Optimizer, Off-Chain `sly_data`
 * local HMAC commitments, and a simulated spending limit.
 *
 * 1 Pi = 1,000,000 micro-Pi (exact integer arithmetic, zero float drift).
 */

export const MICRO_PI = 1_000_000;

export interface TripStop {
  id: string;
  name: string;
  district: string;
  costMicroPi: number;
  minutes: number;
  joyScore: number;
  tags: string[];
}

export interface PrivateSlyData {
  maxBudgetMicroPi: number;
  dietaryNote: string;
  mobilityNote: string;
  seatPreference: string;
}

export interface PublicConsentCard {
  schema: "tripmesh-pi-consent-v2";
  cardId: string;
  travelerHandle: string;
  merchantHandle: string;
  approvedCapMicroPi: number;
  selectedStopIds: string[];
  slyCommitmentHash: string;
  issuedAt: string;
}

export interface ChargeCheckResult {
  allowed: boolean;
  reason: string;
  chargeMicroPi: number;
  remainingCapMicroPi: number;
}

export const SEOUL_CATALOG: TripStop[] = [
  { id: "bukchon", name: "Bukchon Courtyard Tea", district: "Jongno", costMicroPi: 4_500_000, minutes: 65, joyScore: 34, tags: ["quiet", "tea", "step-free"] },
  { id: "gyeongbok", name: "Royal Palace Morning Pass", district: "Gyeongbok", costMicroPi: 3_000_000, minutes: 90, joyScore: 42, tags: ["culture", "step-free"] },
  { id: "seongsu", name: "Seongsu Roastery Tasting", district: "Seongsu", costMicroPi: 5_200_000, minutes: 55, joyScore: 36, tags: ["coffee", "indoor"] },
  { id: "hangang", name: "Han River Sunset E-Ferry", district: "Yeouido", costMicroPi: 7_500_000, minutes: 80, joyScore: 54, tags: ["scenic", "step-free"] },
  { id: "ikseon", name: "Ikseon Vegan Ramen Bar", district: "Ikseon", costMicroPi: 4_800_000, minutes: 50, joyScore: 38, tags: ["vegan", "indoor"] },
  { id: "ddp", name: "DDP Light Art Exhibition", district: "Dongdaemun", costMicroPi: 6_000_000, minutes: 70, joyScore: 46, tags: ["art", "indoor", "step-free"] },
  { id: "namsan", name: "Namsan Cable Car Terrace", district: "Namsan", costMicroPi: 8_200_000, minutes: 75, joyScore: 52, tags: ["scenic", "step-free"] },
  { id: "gwangjang", name: "Artisan Market Food Flight", district: "Euljiro", costMicroPi: 3_800_000, minutes: 45, joyScore: 32, tags: ["local", "indoor"] }
];

import { piToMicroPi, formatPi } from "./amount.ts";
export { piToMicroPi, formatPi };

/**
 * Exact Branch-and-Bound / DP optimizer maximizing total joyScore under BOTH
 * hard integer budget cap (micro-Pi) AND hard time limit (minutes).
 * Guarantees: totalCostMicroPi <= maxBudgetMicroPi && totalMinutes <= maxMinutes.
 */
export function optimizeItinerary(
  catalog: TripStop[],
  maxBudgetMicroPi: number,
  maxMinutes: number,
  requiredTag?: string
): { stops: TripStop[]; totalCostMicroPi: number; totalMinutes: number; totalJoy: number } {
  const capCost = Math.max(0, Math.trunc(Number.isFinite(maxBudgetMicroPi) ? maxBudgetMicroPi : 0));
  const capTime = Math.max(0, Math.trunc(Number.isFinite(maxMinutes) ? maxMinutes : 0));

  const eligible = catalog.filter(
    (s) =>
      Number.isSafeInteger(s.costMicroPi) && s.costMicroPi >= 0 &&
      Number.isSafeInteger(s.minutes) && s.minutes >= 0 &&
      Number.isFinite(s.joyScore) &&
      s.costMicroPi <= capCost &&
      s.minutes <= capTime &&
      (!requiredTag || s.tags.includes(requiredTag))
  );

  let bestJoy = -1;
  let bestCost = 0;
  let bestTime = 0;
  let bestMask: TripStop[] = [];
  const chosen: TripStop[] = [];

  // Suffix upper bound for instant exact optimality even on larger catalogs
  const n = eligible.length;
  const suffixJoy = new Array<number>(n + 1).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) suffixJoy[i] = suffixJoy[i + 1] + Math.max(0,eligible[i].joyScore);

  function dfs(idx: number, cost: number, mins: number, joy: number) {
    if (joy + suffixJoy[idx] < bestJoy) return;
    if (idx === n) {
      if (joy > bestJoy || (joy === bestJoy && cost < bestCost)) {
        bestJoy = joy;
        bestCost = cost;
        bestTime = mins;
        bestMask = [...chosen];
      }
      return;
    }
    const item = eligible[idx];
    if (cost + item.costMicroPi <= capCost && mins + item.minutes <= capTime) {
      chosen.push(item);
      dfs(idx + 1, cost + item.costMicroPi, mins + item.minutes, joy + item.joyScore);
      chosen.pop();
    }
    dfs(idx + 1, cost, mins, joy);
  }

  dfs(0, 0, 0, 0);
  return {
    stops: bestMask,
    totalCostMicroPi: bestCost,
    totalMinutes: bestTime,
    totalJoy: Math.max(0, bestJoy)
  };
}

export function canonicalSlyPayload(sly: PrivateSlyData): string {
  return JSON.stringify({
    maxBudgetMicroPi: Math.trunc(sly.maxBudgetMicroPi),
    dietaryNote: sly.dietaryNote.trim(),
    mobilityNote: sly.mobilityNote.trim(),
    seatPreference: sly.seatPreference.trim()
  });
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Keys live only as long as the corresponding local preview. Exported JSON
// is display data and can never authorize a charge, even after a reload.
const issued = new WeakMap<PublicConsentCard, CryptoKey>();
type Terms = Omit<PublicConsentCard, "slyCommitmentHash">;
function encodeTerms(t: Terms, s: PrivateSlyData) {
  const data = [t.schema, t.cardId, t.travelerHandle, t.merchantHandle,
    t.approvedCapMicroPi, t.selectedStopIds, t.issuedAt, canonicalSlyPayload(s)];
  return new TextEncoder().encode(JSON.stringify(data));
}
async function commitment(key: CryptoKey, bytes: Uint8Array<ArrayBuffer>) {
  const mac = await globalThis.crypto.subtle.sign("HMAC", key, bytes);
  return Array.from(new Uint8Array(mac), b => b.toString(16).padStart(2,"0")).join("");
}

export async function issueConsentCard(params: {
  cardId?: string;
  travelerHandle: string;
  merchantHandle: string;
  approvedCapMicroPi: number;
  selectedStopIds: string[];
  slyData: PrivateSlyData;
}): Promise<PublicConsentCard> {
  if (!Number.isSafeInteger(params.approvedCapMicroPi) || params.approvedCapMicroPi < 0 ||
      !Number.isSafeInteger(params.slyData.maxBudgetMicroPi) || params.slyData.maxBudgetMicroPi < 0 ||
      params.approvedCapMicroPi > params.slyData.maxBudgetMicroPi) {
    throw new Error("Consent cap must be a non-negative integer within the private budget.");
  }
  const terms: Terms = {
    schema: "tripmesh-pi-consent-v2",
    cardId: params.cardId || globalThis.crypto.randomUUID(),
    travelerHandle: params.travelerHandle.trim() || "@seoul_traveler",
    merchantHandle: params.merchantHandle.trim() || "@tripmesh_partner",
    approvedCapMicroPi: params.approvedCapMicroPi,
    selectedStopIds: [...params.selectedStopIds],
    issuedAt: new Date().toISOString()
  };
  if (![terms.cardId, ...terms.selectedStopIds].every(id => typeof id === "string" && id.trim()) ||
      new Set(terms.selectedStopIds).size !== terms.selectedStopIds.length)
    throw new Error("Expected a card ID and distinct stop identifiers.");
  Object.freeze(terms.selectedStopIds);
  const bytes = encodeTerms(terms,params.slyData);
  const key = await globalThis.crypto.subtle.generateKey(
    {name:"HMAC",hash:"SHA-256",length:256},false,["sign"]);
  const card = Object.freeze({...terms, slyCommitmentHash: await commitment(key,bytes)});
  issued.set(card,key);
  return card;
}

export async function verifySlyCommitment(
  sly: PrivateSlyData,
  card: PublicConsentCard
): Promise<{ valid: boolean; computedHash: string; expectedHash: string; reason: string }> {
  const key = issued.get(card);
  const inputValid = Number.isSafeInteger(sly?.maxBudgetMicroPi) &&
    [sly?.dietaryNote,sly?.mobilityNote,sly?.seatPreference].every(v=>typeof v==="string");
  const valid = !!key && inputValid && sly.maxBudgetMicroPi >= card.approvedCapMicroPi &&
    await commitment(key,encodeTerms(card,sly)) === card.slyCommitmentHash;
  return {
    valid,
    computedHash: valid ? card.slyCommitmentHash : "",
    expectedHash: key ? card.slyCommitmentHash : "",
    reason: valid
      ? "The local preview matches the terms and private preferences."
      : "Invalid or expired local preview. Create a new card."
  };
}

/** Strictly enforces Consent Card spending cap before Pi payment execution. */
export function evaluateMerchantCharge(
  card: PublicConsentCard,
  alreadySpentMicroPi: number,
  chargeMicroPi: number
): ChargeCheckResult {
  const spent = alreadySpentMicroPi;
  const charge = chargeMicroPi;
  const cap = card?.approvedCapMicroPi;
  if (![cap, spent, charge].every(Number.isFinite) ||
      !Number.isSafeInteger(spent) || spent < 0 ||
      !Number.isSafeInteger(cap) || cap < 0 ||
      !Number.isSafeInteger(charge) || charge <= 0) {
    return { allowed: false, reason: "INVALID_AMOUNT: Safe integer cap, spend and positive charge required.", chargeMicroPi: charge, remainingCapMicroPi: 0 };
  }
  if (!issued.has(card)) {
    return { allowed:false, reason:"UNVERIFIED_CARD: A current local preview is required.",
      chargeMicroPi:charge, remainingCapMicroPi:0 };
  }
  const remaining = Math.max(0, cap - spent);
  if (charge > remaining) {
    return {
      allowed: false,
      reason: `CAP_EXCEEDED: Merchant requested ${formatPi(charge)} π, exceeding remaining Consent Card cap (${formatPi(remaining)} π).`,
      chargeMicroPi: charge,
      remainingCapMicroPi: remaining
    };
  }
  return {
    allowed: true,
    reason: `Approved under Consent Card cap (${formatPi(remaining - charge)} π remaining).`,
    chargeMicroPi: charge,
    remainingCapMicroPi: remaining - charge
  };
}
