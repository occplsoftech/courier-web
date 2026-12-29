/**
 * The weight charged, as the server works it out: the higher of actual and volumetric. A parcel's is rounded up to the next full kg
 * (0.1 kg is charged as 1 kg, 2.3 kg as 3 kg); a document keeps its grams. Grams are settled first, so 2.0000001 stays 2.
 */
export function chargeableKg(document: boolean, ...weights: number[]): number {
  const kg = Math.round(Math.max(0, ...weights) * 1000) / 1000;
  return document ? kg : Math.ceil(kg);
}

/** A parcel's chargeable weight with the business customer's own minimum for the service type. A document has none, and neither
 *  does a parcel not weighed yet (0 stays 0). */
export function atLeastKg(document: boolean, kg: number, minimum: number | null | undefined): number {
  return document || !(kg > 0) || !minimum ? kg : Math.max(kg, Math.ceil(minimum));
}

/** Whether a package type option ("Document (DOCUMENT)", not "Non Document (NON-DOC)") is the document one. */
export function isDocumentLabel(label: string | null | undefined): boolean {
  return /^\s*doc/i.test(label ?? '');
}
