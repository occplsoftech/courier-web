import { BUSINESS, PUBLIC_PAGE_CONTENT } from './public-page.content';

describe('public page content', () => {
  const text = JSON.stringify(PUBLIC_PAGE_CONTENT);

  it("carries OCCPL's name and contact details, none of Amazing Logistics'", () => {
    expect(PUBLIC_PAGE_CONTENT.home.title).toBe('OCCPL Logistics');
    expect(text).toContain('info@occpllogistics.com');
    expect(text).not.toMatch(/amazing|93710 09372|27AFNPH9732E1Z8|sangamwadi/i);
  });

  it('leaves the GSTIN out while none is set', () => {
    expect(BUSINESS.gstin === '' && /GSTIN/.test(text)).toBe(false);
  });
});
