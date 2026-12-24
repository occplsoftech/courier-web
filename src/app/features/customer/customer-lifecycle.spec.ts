import { describe, expect, it } from 'vitest';
import { AccessRequirement, meetsAccess } from '@core/auth/permission.service';
import { mayChangeStatus } from './customer-access';

const as = (role: string, ...codes: string[]) =>
  ({ canAccess: (r: AccessRequirement) => meetsAccess(r, new Set([role]), (c) => codes.includes(c)) });

describe('Deactivate / Activate a customer', () => {
  it('Customer Service with the Delete right withdraws individuals, not business accounts (ISO53)', () => {
    expect(mayChangeStatus(as('CUSTOMER_SERVICE', 'CUSTOMER_DELETE'), 'INDIVIDUAL')).toBe(true);
    expect(mayChangeStatus(as('CUSTOMER_SERVICE', 'CUSTOMER_DELETE'), 'BUSINESS')).toBe(false);
    expect(mayChangeStatus(as('CUSTOMER_SERVICE', 'CUSTOMER_READ'), 'INDIVIDUAL')).toBe(false);
  });
  it('admin and branch manager as before', () => {
    expect(mayChangeStatus(as('COMPANY_ADMIN', 'CUSTOMER_DEACTIVATE'), 'BUSINESS')).toBe(true);
    expect(mayChangeStatus(as('BRANCH_MANAGER', 'CUSTOMER_DELETE'), 'INDIVIDUAL')).toBe(false);
  });
});
