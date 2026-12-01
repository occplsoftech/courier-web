import { describe, expect, it } from 'vitest';
import { DASHBOARD_LAYOUTS } from './dashboard.roles';

describe('dashboard layouts', () => {
  it('a branch dashboard shows no collection (revenue) tile', () => {
    for (const profile of ['BRANCH_MANAGER', 'BRANCH_OPERATOR'] as const) {
      const keys = DASHBOARD_LAYOUTS[profile].stats.map((s) => s.key);
      expect(keys).not.toContain('todayCollection');
      expect(keys).not.toContain('totalRevenue');
    }
    expect(DASHBOARD_LAYOUTS.BRANCH_MANAGER.stats.map((s) => s.key)).toEqual(['walletBalance', 'todayBookings', 'pendingDelivery']);
  });
});
