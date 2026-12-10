import { PaymentModeChange, PaymentModeTarget } from '@core/models/shipment.model';

const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Why the switch cannot go ahead (a wallet it debits is short), or null when it can. */
export function switchBlocker(pm: PaymentModeChange, target: PaymentModeTarget): string | null {
  if (target.sufficientBalance) return null;
  if (target.direction === 'DEBIT') {
    return `Insufficient wallet balance: available ${money(pm.walletBalance)}, required ${money(target.walletAmount)}.`;
  }
  return `Insufficient delivery branch wallet balance: required ${money(target.deliveryWalletAmount ?? 0)}.`;
}

/** The confirm text for a PAID / TO_PAY switch: every wallet it moves, and which way. */
export function switchMessage(pm: PaymentModeChange, target: PaymentModeTarget): string {
  const lines = target.direction === 'DEBIT'
    ? [`${money(target.walletAmount)} will be debited from the booking branch wallet (available ${money(pm.walletBalance)}).`]
    : [`${money(target.walletAmount)} will be credited back to the booking branch wallet.`];
  if (target.deliveryWalletAmount != null) {
    lines.push(target.direction === 'DEBIT'
      ? `${money(target.deliveryWalletAmount)} TO_PAY debit will be credited back to the delivery branch wallet.`
      : `${money(target.deliveryWalletAmount)} will be debited from the delivery branch wallet (it already received the shipment).`);
  }
  lines.push(`Change ${pm.currentModeName} → ${target.name}?`);
  return lines.join(' ');
}
