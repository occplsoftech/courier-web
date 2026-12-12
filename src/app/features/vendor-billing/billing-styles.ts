/** Styles shared by the statement, note and dispute screens (same look as Cost Lines). */
export const BILLING_CSS = `
  .pg { display: flex; flex-direction: column; gap: 16px; }
  .head-acts { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .card { background: var(--surface); border: 1px solid var(--surface-border); border-radius: var(--r-card); padding: 20px; box-shadow: var(--shadow-clay-sm); }
  .card h2 { margin: 0 0 12px; font: 600 17px var(--font-sans); }
  .filters { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; margin-bottom: 14px; }
  .in { height: 44px; padding: 0 12px; border: 1px solid var(--surface-border); border-radius: var(--r-field); background: var(--surface); color: var(--content-fg); font: 400 16px var(--font-sans); min-width: 0; }
  textarea.in { height: auto; padding: 10px 12px; min-height: 72px; resize: vertical; }
  .filters > select.in { flex: 0 1 200px; }
  .fld > .in { flex: none; } .fld > select.in { min-width: 180px; } select.in:not([multiple]) { height: 44px; }
  .fld { display: flex; flex-direction: column; gap: 4px; font: 600 13px var(--font-sans); color: var(--content-muted); min-width: 0; }
  .form { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; align-items: end; }
  .form .wide { grid-column: 1 / -1; }
  .pill { display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 1px solid var(--surface-border); background: var(--surface); color: var(--content-fg); border-radius: 999px; padding: 7px 14px; min-height: 40px; font: 600 14px var(--font-sans); cursor: pointer; text-decoration: none; }
  .pill:disabled { opacity: .55; cursor: default; }
  .pill--main { background: var(--brand-primary, #1f4fd8); border-color: transparent; color: #fff; }
  .pill--warn { color: #b3261e; border-color: #f0c4c0; }
  .pill mat-icon { font-size: 18px; width: 18px; height: 18px; }
  .tabs { display: flex; gap: 6px; border-bottom: 1px solid var(--surface-border); flex-wrap: wrap; }
  .tab { border: 0; background: none; padding: 10px 14px; font: 600 15px var(--font-sans); color: var(--content-muted); cursor: pointer; border-bottom: 3px solid transparent; }
  .tab.on { color: var(--content-fg); border-bottom-color: var(--brand-primary, #1f4fd8); }
  .t { width: 100%; border-collapse: collapse; } .t th, .t td { text-align: left; padding: 10px 8px; border-bottom: 1px solid var(--surface-border); font: 400 15px var(--font-sans); vertical-align: top; }
  .t th { color: var(--content-muted); font-weight: 600; font-size: 13px; text-transform: uppercase; letter-spacing: .04em; }
  .t tfoot td { font-weight: 600; border-bottom: 0; }
  .num { text-align: right !important; white-space: nowrap; } .nw { white-space: nowrap; }
  .row { cursor: pointer; } .row:hover { background: var(--surface-muted); }
  .sub { color: var(--content-muted); font-size: 14px; }
  .warn { color: #8a5300; font-size: 14px; }
  .bad { color: #b3261e; }
  .st { display: inline-block; padding: 2px 10px; border-radius: 999px; background: var(--surface-muted); font: 600 13px var(--font-sans); white-space: nowrap; }
  .st[data-s=APPROVED], .st[data-s=PAID], .st[data-s=SETTLED], .st[data-s=MATCHED], .st[data-s=RESOLVED] { background: var(--success-bg); color: var(--success); }
  .st[data-s=PENDING_APPROVAL], .st[data-s=INVOICE_RECEIVED], .st[data-s=OPEN] { background: #fff4e0; color: #8a5300; }
  .st[data-s=REJECTED] { background: #fdecea; color: #b3261e; }
  .muted { color: var(--content-muted); margin: 0; }
  .tw { overflow-x: auto; }
  @media (max-width: 900px) { .t { display: block; overflow-x: auto; } }
`;
