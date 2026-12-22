/**
 * TripMesh Pi Core Engine — Exact DP Itinerary Optimizer, Off-Chain `sly_data`
 * SHA-256 Commitments, and Consent-Gated Over-Cap Payment Guard.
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
  schema: "tripmesh-pi-consent-v1";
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

export function piToMicroPi(pi: number | string): number {
  const n = Number(pi);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * MICRO_PI);
}

export function formatPi(microPi: number, decimals = 2): string {
  const safe = Number.isFinite(microPi) ? Math.trunc(microPi) : 0;
  const sign = safe < 0 ? "-" : "";
  const abs = Math.abs(safe);
  const whole = Math.floor(abs / MICRO_PI);
  const frac = Math.floor(abs % MICRO_PI).toString().padStart(6, "0");
  return decimals >= 6 ? `${sign}${whole}.${frac}` : `${sign}${whole}.${frac.slice(0, decimals).padEnd(decimals, "0")}`;
}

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
      s.costMicroPi >= 0 &&
      s.minutes >= 0 &&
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
  for (let i = n - 1; i >= 0; i -= 1) suffixJoy[i] = suffixJoy[i + 1] + eligible[i].joyScore;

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

/**
 * Builds the public Consent Card sent to merchants — raw `sly_data` NEVER leaves
 * the traveler's device; only its SHA-256 commitment hash is included.
 */
export async function issueConsentCard(params: {
  cardId?: string;
  travelerHandle: string;
  merchantHandle: string;
  approvedCapMicroPi: number;
  selectedStopIds: string[];
  slyData: PrivateSlyData;
}): Promise<PublicConsentCard> {
  const hash = await sha256Hex(canonicalSlyPayload(params.slyData));
  return {
    schema: "tripmesh-pi-consent-v1",
    cardId: params.cardId || `tmc-${Date.now().toString(36)}`,
    travelerHandle: params.travelerHandle.trim() || "@seoul_traveler",
    merchantHandle: params.merchantHandle.trim() || "@tripmesh_partner",
    approvedCapMicroPi: Math.max(0, Math.trunc(params.approvedCapMicroPi)),
    selectedStopIds: [...params.selectedStopIds],
    slyCommitmentHash: hash,
    issuedAt: new Date().toISOString()
  };
}

export async function verifySlyCommitment(
  sly: PrivateSlyData,
  card: PublicConsentCard
): Promise<{ valid: boolean; computedHash: string; expectedHash: string; reason: string }> {
  const computedHash = await sha256Hex(canonicalSlyPayload(sly));
  const valid = computedHash.toLowerCase() === card.slyCommitmentHash.toLowerCase();
  return {
    valid,
    computedHash,
    expectedHash: card.slyCommitmentHash,
    reason: valid
      ? "Private off-chain sly_data matches Consent Card SHA-256 commitment."
      : "COMMITMENT MISMATCH: Private preferences were altered after Consent Card signing!"
  };
}

/** Strictly enforces Consent Card spending cap before Pi payment execution. */
export function evaluateMerchantCharge(
  card: PublicConsentCard,
  alreadySpentMicroPi: number,
  chargeMicroPi: number
): ChargeCheckResult {
  const spent = Math.max(0, Math.trunc(alreadySpentMicroPi));
  const charge = Math.trunc(chargeMicroPi);
  const remaining = Math.max(0, card.approvedCapMicroPi - spent);
  if (!Number.isFinite(charge) || charge <= 0) {
    return { allowed: false, reason: "INVALID_AMOUNT: Charge must be positive.", chargeMicroPi: charge, remainingCapMicroPi: remaining };
  }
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
