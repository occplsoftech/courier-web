import { afterEach, describe, expect, it, vi } from 'vitest';
import { printLetterhead } from './letterhead-print.util';
import { newDrs } from '@features/shipment-movement/components/outscan-assign-dialog';

const sheet = { title: 'MANIFEST', company: null, details: [[{ label: 'Manifest No', value: 'M-1' }]], columns: [{ label: 'Sr' }], rows: [['1']] };

function fakeWindow(closed = false) {
  const html: string[] = [];
  const win = { closed, focus: vi.fn(), document: { open: vi.fn(), write: (s: string) => html.push(s), close: vi.fn() } };
  return { win: win as unknown as Window, html };
}

describe('print straight after creating a manifest or DRS', () => {
  afterEach(() => vi.restoreAllMocks());

  it('fills the window opened at the click instead of opening another (which a browser would block)', () => {
    const open = vi.spyOn(window, 'open');
    const { win, html } = fakeWindow();
    expect(printLetterhead(sheet, win)).toBe(true);
    expect(open).not.toHaveBeenCalled();
    expect(html.join('')).toContain('MANIFEST');
  });

  it('opens its own window when the one from the click was closed', () => {
    const { win: own, html } = fakeWindow();
    const open = vi.spyOn(window, 'open').mockReturnValue(own);
    printLetterhead(sheet, fakeWindow(true).win);
    expect(open).toHaveBeenCalledOnce();
    expect(html.join('')).toContain('M-1');
  });

  it("a new DRS prints as today's run of that delivery boy at this branch", () => {
    const d = newDrs('DRS-0042', 'u1', null, 'b1', 3);
    expect(d).toMatchObject({ drsNumber: 'DRS-0042', deliveryUserId: 'u1', coLoaderId: null, deliveryBranchId: 'b1', shipmentCount: 3 });
    expect(d.runDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('DRS barcode', () => {
  it('prints a barcode above each shipment number in a barcode column, and none for a blank or other column', () => {
    const { win, html } = fakeWindow();
    printLetterhead({ ...sheet, title: 'DELIVERY RUN SHEET', columns: [{ label: 'Sr' }, { label: 'Shipment No', barcode: true }, { label: 'Receiver' }],
      rows: [['1', 'BC0001-000002', 'Ravi'], ['2', '—', 'Asha']] }, win);
    const out = html.join('');
    const cells = out.split('<td').slice(1);
    expect(cells[1]).toContain('<div class="bc"><svg');
    expect(cells[1]).toContain('BC0001-000002</td>');
    expect(cells[1].indexOf('<svg')).toBeLessThan(cells[1].indexOf('BC0001-000002'));   // barcode above the number
    expect(cells[0]).not.toContain('<svg');
    expect(cells[2]).not.toContain('<svg');
    expect(cells[4]).not.toContain('<svg');   // "—": no barcode
  });
});
