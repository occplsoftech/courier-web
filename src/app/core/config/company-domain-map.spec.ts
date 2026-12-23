import { companyCodeForHostname, signInCompanyCode } from './company-domain-map';

describe('companyCodeForHostname', () => {
  it('defaults OCCPL on occplsoftech.com and its subdomains', () => {
    expect(companyCodeForHostname('courier.dev.occplsoftech.com')).toBe('OCCPL');
    expect(companyCodeForHostname('courier.occplsoftech.com')).toBe('OCCPL');
    expect(companyCodeForHostname('occplsoftech.com')).toBe('OCCPL');
  });
  it('keeps exact entries and ignores look-alike domains', () => {
    expect(companyCodeForHostname('vendor.amazinglpl.com')).toBe('AMAZING_LOGISTICS');
    expect(companyCodeForHostname('portal.occpllogistics.com')).toBe('OCCPL');
    expect(companyCodeForHostname('PORTAL.OCCPLLOGISTICS.COM')).toBe('OCCPL');
    expect(companyCodeForHostname('www.occpllogistics.com')).toBeUndefined();
    expect(companyCodeForHostname('evil-occplsoftech.com')).toBeUndefined();
    expect(companyCodeForHostname('localhost')).toBeUndefined();
  });
});

describe('signInCompanyCode', () => {
  it('is OCCPL unless the address belongs to another company', () => {
    expect(signInCompanyCode('portal.occpllogistics.com')).toBe('OCCPL');
    expect(signInCompanyCode('localhost')).toBe('OCCPL');
    expect(signInCompanyCode('vendor.amazinglpl.com')).toBe('AMAZING_LOGISTICS');
  });
});
