/** Decimal boundary shared by the HTTP fixture, UI and local preview. */
export function piToMicroPi(value: string | number): number {
  if (typeof value !== "string" && typeof value !== "number") throw new Error("Expected a decimal amount.");
  const text = String(value);
  if (!/^(0|[1-9][0-9]{0,9})(?:\.[0-9]{1,6})?$/.test(text)) {
    throw new Error("Use a non-negative decimal amount with at most six fractional digits.");
  }
  const [whole, fraction = ""] = text.split(".");
  const units = Number(whole) * 1_000_000 + Number(fraction.padEnd(6, "0"));
  if (!Number.isSafeInteger(units) || Number(text) !== units / 1_000_000 ||
      (typeof value === "string" && piToMicroPi(Number(text)) !== units)) {
    throw new Error("Amount cannot be represented exactly in this preview.");
  }
  return units;
}

export function previewUnits(value: string): number {
  try { return piToMicroPi(value); } catch { return 0; }
}

/** Always show all significant digits, even when a split leaves a single micro-Pi. */
export function formatPi(units: number, minDecimals = 2): string {
  if (!Number.isSafeInteger(units)) throw new Error("Invalid integer amount.");
  const abs = String(Math.abs(units)).padStart(7,"0");
  const digits = abs.slice(-6).replace(/0+$/, "").padEnd(minDecimals,"0");
  return (units < 0 ? "-" : "") + abs.slice(0,-6) + (digits ? "." + digits : "");
}
