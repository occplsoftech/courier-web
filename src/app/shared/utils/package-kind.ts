/** What is booked: a document, a parcel or a laptop. A laptop is weighed like a parcel but has its own package type, so its own rates. */
export type PackageKind = 'DOCUMENT' | 'PARCEL' | 'LAPTOP';

export const PACKAGE_KIND_LABELS: Record<PackageKind, string> = { DOCUMENT: 'Document', PARCEL: 'Non-Document (Parcel)', LAPTOP: 'Laptop' };

/** Whether a package type option ("Laptop (LAPTOP)") is the laptop one. */
export function isLaptopLabel(label: string | null | undefined): boolean {
  return /\blaptop\b/i.test(label ?? '');
}

/** The company's package type for the kind, from the package type options; null when it has none. */
export function packageTypeOf<T>(kind: PackageKind | null, options: readonly { value: T; label: string }[]): string | null {
  const opt = options.find((o) => kind === 'DOCUMENT' ? /^\s*doc/i.test(o.label) && !/non/i.test(o.label)
    : kind === 'LAPTOP' ? isLaptopLabel(o.label) : /non[\s-]?doc/i.test(o.label));
  return opt ? String(opt.value) : null;
}

/** The kind a saved shipment was booked as. */
export function savedKind(edit: { document: boolean; laptop?: boolean }): PackageKind {
  return edit.document ? 'DOCUMENT' : edit.laptop ? 'LAPTOP' : 'PARCEL';
}
