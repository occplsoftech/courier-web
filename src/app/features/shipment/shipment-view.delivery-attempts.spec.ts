import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { ShipmentResponse } from '@core/models/shipment.model';
import { ShipmentView } from './shipment-view';

/** Failed deliveries, new tries and the return to the sender on the staff shipment page. */
describe('ShipmentView — delivery attempts and returns', () => {
  const page = (s: Partial<ShipmentResponse>, history: object[]) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    const f = TestBed.createComponent(ShipmentView);
    f.detectChanges();
    const c = f.componentInstance as unknown as Record<string, any>;
    c['loading'].set(false);
    c['loadingDetails'].set(false);
    c['statusHistory'].set(history);
    c['shipment'].set({ id: 's1', shipmentNumber: 'OC1', status: 'IN_SCAN', items: [], ...s } as ShipmentResponse);
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    return {
      badge: el.querySelector('app-tracking-card app-status-badge')?.textContent?.trim(),
      notice: el.querySelector('[data-undelivered]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      lines: Array.from(el.querySelectorAll('[data-combined-history] strong')).map((e) => e.textContent?.trim()),
      text: el.textContent ?? ''
    };
  };
  const out = { id: '1', status: 'OUT_FOR_DELIVERY', changedAt: '2026-12-23T07:00:00Z' };
  const failed = { id: '2', status: 'IN_SCAN', changedAt: '2026-12-23T09:00:00Z', step: 'UNDELIVERED', title: 'Undelivered (attempt 1)' };
  const undelivered = { attempts: 1, reason: 'PREMISES_CLOSED', reasonLabel: 'Premises closed', note: null, at: '2026-12-23T09:00:00Z', open: true, returnDue: false } as const;

  it('reads Undelivered with the reason, not In Scan', () => {
    const p = page({ undelivered }, [out, failed]);
    expect(p.badge).toBe('Undelivered (attempt 1)');
    expect(p.notice).toContain('Undelivered (attempt 1): Premises closed');
    expect(p.lines).toEqual(['Undelivered (attempt 1)', 'Out for delivery']);
    expect(p.text).not.toContain('The courier has not sent any scans yet');
  });

  it('a new try closes the notice but keeps the failed one in the history', () => {
    const again = { id: '3', status: 'OUT_FOR_DELIVERY', changedAt: '2026-12-24T07:00:00Z', step: 'REATTEMPT', title: 'Out for delivery again (attempt 2)' };
    const p = page({ status: 'OUT_FOR_DELIVERY', undelivered: { ...undelivered, open: false } }, [out, failed, again]);
    expect(p.notice).toBeNull();
    expect(p.lines).toEqual(['Out for delivery again (attempt 2)', 'Undelivered (attempt 1)', 'Out for delivery']);
  });

  it('a return says so until it is handed back', () => {
    const rto = { startedAt: null, backAtOrigin: false, deliveredAt: null, handedTo: null };
    expect(page({ status: 'DISPATCHED', rto }, []).badge).toBe('Returning to sender (RTO)');
    expect(page({ status: 'RETURNED', rto }, []).badge).toBe('Returned');
  });

  it('an ordinary shipment keeps the fixed steps', () => {
    expect(page({}, [out]).lines).toEqual([]);
  });
});
