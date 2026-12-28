/**
 * The weight charged: the higher of actual and volumetric, rounded up to the next full kg as the server does
 * (0.1 kg is charged as 1 kg, 2.3 kg as 3 kg). Grams are settled first, so 2.0000001 from the division stays 2.
 */
export function chargeableKg(...weights: number[]): number {
  return Math.ceil(Math.round(Math.max(0, ...weights) * 1000) / 1000);
}
