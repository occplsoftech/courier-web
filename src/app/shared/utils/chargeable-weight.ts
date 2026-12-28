/**
 * The weight charged, as the server works it out: the higher of actual and volumetric. A parcel's is rounded up to the next full kg
 * (0.1 kg is charged as 1 kg, 2.3 kg as 3 kg); a document keeps its grams. Grams are settled first, so 2.0000001 stays 2.
 */
export function chargeableKg(document: boolean, ...weights: number[]): number {
  const kg = Math.round(Math.max(0, ...weights) * 1000) / 1000;
  return document ? kg : Math.ceil(kg);
}

/** Whether a package type option ("Document (DOCUMENT)", not "Non Document (NON-DOC)") is the document one. */
export function isDocumentLabel(label: string | null | undefined): boolean {
  return /^\s*doc/i.test(label ?? '');
}
