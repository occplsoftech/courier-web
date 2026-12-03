import { challanAmount, challanAmountWords, challanDate, renderDeliveryChallanHtml, renderDlc2Html } from './delivery-challan-print.util';

describe('Delivery Challan print', () => {
  const data = {
    dcId: '26110000040', date: '2026-11-30', fromCity: 'Pune', destination: 'Chakeri',
    consignorName: 'CS Creation', consignorAddress: null, consignorCity: 'Pune', consignorPincode: '411016', consignorPhone: '8459675929',
    consigneeName: 'Amit Mishra', consigneeAddress: 'A-20 near V Mart, Pali Road, Kanpur', consigneeCity: 'Chakeri',
    consigneePincode: '208008', consigneePhone: '7457914634', description: 'cloths', quantity: 1, amount: 100
  };

  it('formats the date, amount and amount in words as the owner\'s format', () => {
    expect(challanDate('2026-11-30')).toBe('30/11/2026');
    expect(challanAmount(100)).toBe('100.0');
    expect(challanAmount(99.5)).toBe('99.5');
    expect(challanAmountWords(100)).toBe('ONE HUNDRED ONLY');
  });

  it('prints every block of the challan', () => {
    const html = renderDeliveryChallanHtml(data, false);
    for (const t of ['DELIVERY CHALLAN', 'CONSIGNOR:', 'CS CREATION', 'PUNE - 411016', 'PHONE NO: 8459675929',
      'DC ID: 26110000040', 'DATE: 30/11/2026', 'FROM - PUNE', 'CONSIGNEE:', 'AMIT MISHRA', 'CHAKERI - 208008',
      'PHONE NO: 7457914634', 'DESTINATION - CHAKERI', 'NOT FOR SALE', 'cloths', 'TOTAL AMOUNT - ONE HUNDRED ONLY',
      '100.0', 'For Authorized Signatory']) {
      expect(html).toContain(t);
    }
    expect(html).not.toContain('window.print');
  });

  it('escapes what people typed', () => {
    expect(renderDeliveryChallanHtml({ ...data, description: '<b>x</b>' }, false)).toContain('&lt;b&gt;x&lt;/b&gt;');
  });

  it('DLC 2: U Code and installation / receiver lines; no amount, from or destination', () => {
    const html = renderDlc2Html({ ...data, ucode: '1234567890' }, false);
    for (const t of ['DELIVERY CHALLAN', 'CONSIGNOR:', 'CS CREATION', 'DC ID: 26110000040', 'DATE: 30/11/2026',
      'CONSIGNEE:', 'AMIT MISHRA', 'CHAKERI - 208008', 'U CODE - 1234567890', 'DESCRIPTION', 'QUANTITY', 'cloths',
      'INSTALLATION REQUIRED? (YES / NO)', "RECEIVER'S NAME", 'INCORRECT ADDRESS', 'CLIENT DENIED',
      'Stamp &amp; Signature', 'For CONSIGNEE Signatory']) {
      expect(html).toContain(t);
    }
    for (const t of ['FROM -', 'DESTINATION -', 'AMOUNT', 'NOT FOR SALE', 'Authorized Signatory']) expect(html).not.toContain(t);
  });
});
