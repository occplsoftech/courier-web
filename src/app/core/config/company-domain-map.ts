/** Hostname → company code, for auto-filling login's company code field.
 *  Add an entry per company domain as they're provisioned. */
export const COMPANY_DOMAIN_MAP: Record<string, string> = {
  'vendor.amazinglpl.com': 'AMAZING_LOGISTICS',
  // OCCPL's portal on its own brand domain (owner, 2026-12-18); the rest of occpllogistics.com is the public website.
  'portal.occpllogistics.com': 'OCCPL'
};

/** Whole domains owned by one company: the domain itself and every subdomain
 *  (e.g. courier.dev.occplsoftech.com, courier.occplsoftech.com) sign in to that company by default. */
export const COMPANY_DOMAIN_SUFFIXES: Record<string, string> = {
  'occplsoftech.com': 'OCCPL'
};

/** Looks up the current hostname; undefined if no company owns this domain. */
export function companyCodeForHostname(hostname: string): string | undefined {
  const host = (hostname || '').toLowerCase();
  if (COMPANY_DOMAIN_MAP[host]) return COMPANY_DOMAIN_MAP[host];
  const suffix = Object.keys(COMPANY_DOMAIN_SUFFIXES).find((d) => host === d || host.endsWith('.' + d));
  return suffix ? COMPANY_DOMAIN_SUFFIXES[suffix] : undefined;
}

/** The company people sign in to on an address no company owns (e.g. localhost). */
export const DEFAULT_COMPANY_CODE = 'OCCPL';

/** The company code used at sign-in without showing it: the address's own company, else OCCPL. */
export function signInCompanyCode(hostname: string): string {
  return companyCodeForHostname(hostname) ?? DEFAULT_COMPANY_CODE;
}
