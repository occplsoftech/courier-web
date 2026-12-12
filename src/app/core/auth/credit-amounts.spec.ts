import { rolesSeeCreditAmounts } from './auth.service';

describe('rolesSeeCreditAmounts', () => {
  it('lets the company admin and platform staff see credit (To Be Billed) amounts', () => {
    for (const r of ['COMPANY_ADMIN', 'SUPER_ADMIN', 'PLATFORM_ADMIN']) expect(rolesSeeCreditAmounts([r])).toBe(true);
    expect(rolesSeeCreditAmounts(['BRANCH_MANAGER', 'COMPANY_ADMIN'])).toBe(true);
  });

  it('hides them from every branch-level role', () => {
    for (const r of ['BRANCH_MANAGER', 'HUB_MANAGER', 'BOOKING_OPERATOR', 'DELIVERY_OPERATOR', 'ACCOUNTS', 'FINANCE_USER', 'CUSTOMER_SERVICE', 'VIEWER']) {
      expect(rolesSeeCreditAmounts([r])).toBe(false);
    }
    expect(rolesSeeCreditAmounts([])).toBe(false);
  });
});
