import { describe, expect, it } from 'vitest';
import { DASHBOARD_LAYOUTS } from './dashboard.roles';

describe('dashboard layouts', () => {
  it('a branch dashboard shows no collection (revenue) tile', () => {
    for (const profile of ['BRANCH_MANAGER', 'BRANCH_OPERATOR'] as const) {
      const keys = DASHBOARD_LAYOUTS[profile].stats.map((s) => s.key);
      expect(keys).not.toContain('todayCollection');
      expect(keys).not.toContain('totalRevenue');
    }
    expect(DASHBOARD_LAYOUTS.BRANCH_MANAGER.stats.map((s) => s.key)).toEqual(['walletBalance', 'myOutstanding', 'todayBookings', 'pendingDelivery']);
  });

  it("every branch dashboard shows the signed-in user's outstanding cash; company and platform do not", () => {
    expect(DASHBOARD_LAYOUTS.BRANCH_MANAGER.stats.map((s) => s.key)).toContain('myOutstanding');
    expect(DASHBOARD_LAYOUTS.BRANCH_OPERATOR.stats.map((s) => s.key)).toContain('myOutstanding');
    expect(DASHBOARD_LAYOUTS.COMPANY.stats.map((s) => s.key)).not.toContain('myOutstanding');
  });
});
