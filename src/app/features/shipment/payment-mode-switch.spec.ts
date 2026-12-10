import { describe, expect, it } from 'vitest';
import { PaymentModeChange, PaymentModeTarget } from '@core/models/shipment.model';
import { switchBlocker, switchMessage } from './payment-mode-switch';

const pm: PaymentModeChange = {
  currentModeId: 'm1', currentModeName: 'To Pay', changeable: true, currentNetAmount: 150, walletBalance: 1000,
  changed: false, changedFromModeName: null, changedAt: null, targets: []
};
const target = (t: Partial<PaymentModeTarget>): PaymentModeTarget => ({
  id: 'm2', name: 'Paid', direction: 'DEBIT', netAmount: 140, walletAmount: 140, sufficientBalance: true,
  deliveryBranchId: null, deliveryWalletAmount: null, ...t
});

describe('payment mode switch confirm', () => {
  it('names only the booking branch before the shipment reaches its delivery branch', () => {
    const text = switchMessage(pm, target({}));
    expect(text).toContain('debited from the booking branch wallet');
    expect(text).not.toContain('delivery branch');
  });

  it('says the delivery branch gets its TO_PAY debit back on a switch to PAID after arrival', () => {
    const text = switchMessage(pm, target({ deliveryBranchId: 'b2', deliveryWalletAmount: 150 }));
    expect(text).toContain('credited back to the delivery branch wallet');
  });

  it('says the delivery branch is debited on a switch to TO_PAY after arrival', () => {
    const text = switchMessage({ ...pm, currentModeName: 'Paid' },
      target({ name: 'To Pay', direction: 'CREDIT', deliveryBranchId: 'b2', deliveryWalletAmount: 160 }));
    expect(text).toContain('credited back to the booking branch wallet');
    expect(text).toContain('debited from the delivery branch wallet');
  });

  it('blocks a switch whose debited wallet is short', () => {
    expect(switchBlocker(pm, target({}))).toBeNull();
    expect(switchBlocker(pm, target({ sufficientBalance: false }))).toContain('Insufficient wallet balance');
    expect(switchBlocker(pm, target({ direction: 'CREDIT', sufficientBalance: false, deliveryWalletAmount: 160 })))
      .toContain('delivery branch');
  });
});
