const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n];
  return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  return [h ? ONES[h] + ' hundred' : '', rest ? (h ? 'and ' : '') + belowHundred(rest) : ''].filter(Boolean).join(' ');
}

/**
 * A rupee amount in words, Indian grouping (crore, lakh, thousand): 32249 → "Thirty Two Thousand Two Hundred And Forty Nine
 * Rupees Only". Every word starts with a capital; paise are added when there are any.
 */
export function amountInWords(amount: number): string {
  const value = Math.round(Math.abs(amount) * 100);
  let rupees = Math.floor(value / 100);
  const paise = value % 100;
  if (rupees === 0 && paise === 0) return 'Zero Rupees Only';
  const parts: string[] = [];
  const crore = Math.floor(rupees / 10000000); rupees %= 10000000;
  const lakh = Math.floor(rupees / 100000); rupees %= 100000;
  const thousand = Math.floor(rupees / 1000); rupees %= 1000;
  if (crore) parts.push(belowThousand(crore) + ' crore');
  if (lakh) parts.push(belowHundred(lakh) + ' lakh');
  if (thousand) parts.push(belowHundred(thousand) + ' thousand');
  if (rupees) parts.push(belowThousand(rupees));
  let words = parts.join(' ');
  words = words ? words + ' rupees' : '';
  if (paise) words += (words ? ' and ' : '') + belowHundred(paise) + ' paise';
  words += ' only';
  return ((amount < 0 ? 'minus ' : '') + words).replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
