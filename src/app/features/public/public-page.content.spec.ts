import { BUSINESS, PUBLIC_PAGE_CONTENT } from './public-page.content';

describe('public page content', () => {
  const text = JSON.stringify(PUBLIC_PAGE_CONTENT);

  it("carries OCCPL's name and contact details, none of Amazing Logistics'", () => {
    expect(PUBLIC_PAGE_CONTENT.home.title).toBe('OCCPL Logistics Pvt Ltd');
    expect(text).toContain('info@occpllogistics.com');
    expect(text).not.toMatch(/amazing|93710 09372|27AFNPH9732E1Z8|sangamwadi/i);
  });

  it("shows OCCPL's GSTIN on About Us and in the payment policy", () => {
    expect(BUSINESS.gstin).toBe('27AABCO9027D1ZK');
    expect(JSON.stringify(PUBLIC_PAGE_CONTENT.about)).toContain('GSTIN: 27AABCO9027D1ZK');
    expect(JSON.stringify(PUBLIC_PAGE_CONTENT['payment-policy'])).toContain('Our GSTIN is 27AABCO9027D1ZK.');
  });
});
