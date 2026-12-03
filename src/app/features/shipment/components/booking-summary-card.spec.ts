import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BookingSummaryCard } from './booking-summary-card';

describe('BookingSummaryCard', () => {
  const render = (inputs: Record<string, unknown>) => {
    const f = TestBed.createComponent(BookingSummaryCard);
    for (const [k, v] of Object.entries(inputs)) f.componentRef.setInput(k, v);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    return (sel: string) => (el.querySelector(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();
  };

  it('shows route, payment mode, forwarding no., booking branch and who booked it', () => {
    const t = render({
      fromCity: 'Pune', fromPincode: '411001', toCity: 'Bhopal', toPincode: '462001',
      paymentMode: 'To Pay', paymentStatus: 'PENDING', forwardingNumbers: ['FWD-1', 'DL998 (Delhivery)'],
      bookingBranch: 'Pune Hub', bookedBy: 'Ravi Kumar', bookedAt: '2026-12-02T08:14:00Z'
    });
    expect(t('[data-bs-from]')).toContain('Pune');
    expect(t('[data-bs-from]')).toContain('411001');
    expect(t('[data-bs-to]')).toContain('Bhopal');
    expect(t('[data-bs-payment]')).toContain('To Pay');
    expect(t('[data-bs-payment]')).toContain('Payment pending');
    expect(t('[data-bs-forwarding]')).toContain('FWD-1');
    expect(t('[data-bs-forwarding]')).toContain('DL998 (Delhivery)');
    expect(t('[data-bs-branch]')).toContain('Pune Hub');
    expect(t('[data-bs-booked-by]')).toContain('Ravi Kumar');
    expect(t('[data-bs-booked-by]')).toContain('2026');
  });

  it('says when there is no forwarding number yet and shows dashes for missing values', () => {
    const t = render({ forwardingNumbers: [] });
    expect(t('[data-bs-forwarding]')).toContain('Not given yet');
    expect(t('[data-bs-from]')).toContain('—');
    expect(t('[data-bs-booked-by]')).toContain('—');
  });
});
