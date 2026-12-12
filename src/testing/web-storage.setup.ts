/**
 * Node 25+ ships its own `localStorage` / `sessionStorage` globals. Without `--localstorage-file` they are
 * unusable (no `clear`, `getItem`, ...) and they hide jsdom's working ones, so specs that touch storage fail on
 * those Node versions while passing on Node 22 (CI). Put a plain in-memory Storage back when that happens.
 */
class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number { return this.data.size; }
  clear(): void { this.data.clear(); }
  getItem(key: string): string | null { return this.data.has(key) ? this.data.get(key)! : null; }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string): void { this.data.delete(key); }
  setItem(key: string, value: string): void { this.data.set(key, String(value)); }
}

for (const name of ['localStorage', 'sessionStorage'] as const) {
  let usable = false;
  try {
    const s = (globalThis as Record<string, unknown>)[name] as Storage | undefined;
    usable = !!s && typeof s.clear === 'function' && typeof s.getItem === 'function';
  } catch {
    usable = false;
  }
  if (!usable) {
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, name, { value: storage, configurable: true, writable: true });
    if (typeof window !== 'undefined' && window !== (globalThis as unknown)) {
      Object.defineProperty(window, name, { value: storage, configurable: true, writable: true });
    }
  }
}
