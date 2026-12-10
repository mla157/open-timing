import { afterEach } from 'vitest';

/** A `Storage` kept in memory. */
class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number {
    return this.data.size;
  }
  clear(): void {
    this.data.clear();
  }
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
}

// Registered for every test file of the repository (see vitest.config.ts). Only the frontend
// tests run in a DOM, so everything here applies only there.
if (typeof document !== 'undefined') {
  const { cleanup } = await import('@testing-library/react');

  // Node 25+ has its own `localStorage` global that is unusable without a flag, and it hides
  // the one of jsdom. Tests get a working one.
  const storage = new MemoryStorage();
  for (const target of [globalThis, window]) {
    Object.defineProperty(target, 'localStorage', { value: storage, configurable: true });
  }

  // jsdom has no canvas; axe-core probes for one and jsdom would print "not implemented".
  HTMLCanvasElement.prototype.getContext = () => null;

  // The data router of react-router builds `Request` objects of Node (undici) with the
  // `AbortSignal` of jsdom, which undici rejects. Tests do not need the abort wiring.
  const NodeRequest = globalThis.Request;
  globalThis.Request = class TestRequest extends NodeRequest {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(input, init?.signal == null ? init : { ...init, signal: null });
    }
  };

  afterEach(() => {
    cleanup();
    document.documentElement.removeAttribute('lang');
    document.documentElement.removeAttribute('data-outdoor');
    document.documentElement.removeAttribute('data-theme');
    document.title = '';
    storage.clear();
  });
}
