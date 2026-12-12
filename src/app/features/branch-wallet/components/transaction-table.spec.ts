import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { TransactionTable } from './transaction-table';
import { WalletTransaction } from '@core/models/wallet.model';

const entry = (over: Partial<WalletTransaction> = {}): WalletTransaction => ({
  id: 'e1', companyId: 'co', walletId: 'w1', transactionNo: 'TXN-1', transactionType: 'DR', transactionTypeLabel: 'Debit',
  subTransactionType: 'SBK', subTransactionTypeLabel: 'Shipment Booking', amount: 120, balanceBefore: 1000,
  balanceAfter: 880, referenceType: 'SHIPMENT', referenceId: 'OCC1', createdAt: '2026-12-11T10:05:00Z', ...over
} as WalletTransaction);

describe('TransactionTable', () => {
  function render(rows: WalletTransaction[]) {
    TestBed.configureTestingModule({ providers: [provideNoopAnimations()] });
    const f = TestBed.createComponent(TransactionTable);
    f.componentRef.setInput('rows', rows);
    f.detectChanges();
    return f.nativeElement as HTMLElement;
  }

  it('shows the receiver name with the destination area and city', () => {
    const el = render([entry({ receiverName: 'Asha Patil', receiverArea: 'Kothrud', receiverCity: 'Pune' })]);
    expect(el.textContent).toContain('Customer / To Location');
    expect(el.textContent).toContain('Asha Patil');
    expect(el.textContent).toContain('Kothrud, Pune');
  });

  it('shows a dash for an entry with no shipment receiver', () => {
    const el = render([entry({ referenceType: 'MANUAL', referenceId: null })]);
    expect(el.textContent).not.toContain('Asha Patil');
    expect(el.querySelectorAll('.dash').length).toBeGreaterThan(0);
  });
});
