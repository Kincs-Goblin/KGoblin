import { AppError } from "../errors";

/** 10000 bázispont = 100%. */
export const BASIS_POINTS = 10_000;

export function assertMinorAmount(value: number, field: string, { positive = false } = {}): number {
  if (!Number.isSafeInteger(value) || value < 0 || (positive && value === 0)) {
    throw new AppError("PRICING.INVALID_INPUT", {
      internalReason: `${field}: ${String(value)} nem ${positive ? "pozitív" : "nemnegatív"} egész minor unit`,
    });
  }
  return value;
}

export type DivisionRounding = "ceil" | "half-up";

/**
 * `amount * numerator / denominator` nemnegatív egészekre, BigInt-tel (float és pontosságvesztés nélkül).
 * `ceil`: felfelé, `half-up`: kerekítés a legközelebbire, félnél felfelé.
 */
export function mulDiv(
  amount: number,
  numerator: number,
  denominator: number,
  rounding: DivisionRounding,
): number {
  const a = BigInt(amount) * BigInt(numerator);
  const d = BigInt(denominator);
  const quotient = rounding === "ceil" ? (a + d - 1n) / d : (2n * a + d) / (2n * d);
  return toSafeNumber(quotient);
}

export function toSafeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AppError("PRICING.INVALID_INPUT", {
      internalReason: `Az összeg túllépi a biztonságos egész tartományt: ${value.toString()}`,
    });
  }
  return Number(value);
}

export function addMinor(...amounts: number[]): number {
  return toSafeNumber(amounts.reduce((sum, amount) => sum + BigInt(amount), 0n));
}
