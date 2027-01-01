/** Rounds an amount by the company's Round Off rule (Settings → Finance): the server's `RoundingRule.apply`. */
export function roundTo(amount: number, rule: string): number {
  switch (rule) {
    case 'NEAREST_ONE': return Math.round(amount);
    case 'NEAREST_FIVE': return Math.round(amount / 5) * 5;
    case 'NEAREST_TEN': return Math.round(amount / 10) * 10;
    default: return Math.round(amount * 100) / 100;
  }
}
