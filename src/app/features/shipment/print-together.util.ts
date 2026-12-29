/**
 * Joins print pages that are whole HTML documents of their own into one, so they print as a single job (one print
 * dialog). The pages share class names (.goods, .party), so each one's styles are limited to its own page; each page keeps
 * its own @page margin and starts on a new sheet.
 */
export function joinPrintPages(title: string, pages: string[], autoPrint = true): string {
  const css: string[] = [];
  const bodies: string[] = [];
  pages.forEach((html, i) => {
    const page = new DOMParser().parseFromString(html, 'text/html');
    const name = `sheet${i + 1}`;
    const styles = Array.from(page.querySelectorAll('style')).map((s) => s.textContent ?? '').join('\n');
    css.push(ownStyles(styles, name), `.${name} { page: ${name}; }`, i ? `.${name} { break-before: page; }` : '');
    page.querySelectorAll('script, style').forEach((el) => el.remove());
    bodies.push(`<div class="${name}">${page.body.innerHTML}</div>`);
  });
  const safeTitle = title.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  return `<!doctype html><html><head><meta charset="utf-8"><title>${safeTitle}</title><style>
  body { margin: 0; }
  ${css.join('\n  ')}
  </style></head><body>${bodies.join('')}${autoPrint ? '<script>window.onload=function(){window.focus();window.print();}</script>' : ''}</body></html>`;
}

/** The flat rules of our print pages, limited to `.name`: `@page` becomes that sheet's own page, `body` the sheet itself. */
function ownStyles(css: string, name: string): string {
  return css.replace(/([^{}]+)\{([^{}]*)\}/g, (_, selectors: string, rules: string) => {
    const scoped = selectors.split(',').map((s) => s.trim())
      .map((s) => s === '@page' ? `@page ${name}` : s === 'body' ? `.${name}` : `.${name} ${s}`).join(', ');
    return `${scoped} {${rules}}\n`;
  });
}
