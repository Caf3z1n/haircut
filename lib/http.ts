import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

// ---------------------------------------------------------------------------
// Cache: memory, plus a small disk cache in .cache/ when the filesystem is writable
// (local dev). Cached entries keep their original fetch time so provenance stays honest.
// ---------------------------------------------------------------------------

interface Entry {
  body: unknown;
  fetchedAt: string;
  expires: number;
}

const mem = new Map<string, Entry>();
const CACHE_DIR = path.join(process.cwd(), ".cache");
const diskEnabled = !process.env.VERCEL && process.env.HAIRCUT_DISK_CACHE !== "0";

function keyFile(key: string) {
  return path.join(CACHE_DIR, crypto.createHash("sha1").update(key).digest("hex") + ".json");
}

function cacheGet(key: string): Entry | null {
  const now = Date.now();
  const m = mem.get(key);
  if (m && m.expires > now) return m;
  if (!diskEnabled) return null;
  try {
    const e = JSON.parse(fs.readFileSync(keyFile(key), "utf8")) as Entry;
    if (e.expires > now) {
      mem.set(key, e);
      return e;
    }
  } catch {
    /* miss */
  }
  return null;
}

function cacheSet(key: string, e: Entry) {
  mem.set(key, e);
  if (!diskEnabled) return;
  try {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
    fs.writeFileSync(keyFile(key), JSON.stringify(e));
  } catch {
    /* read-only fs: memory cache only */
  }
}

// ---------------------------------------------------------------------------
// Pacing: one queue per host. Requests are spaced by 60s/ratePerMin when a rate is set.
// A 429 pauses the whole host for Retry-After (or a backoff when the header is absent).
// ---------------------------------------------------------------------------

interface HostState {
  chain: Promise<void>;
  nextAt: number;
}
const hosts = new Map<string, HostState>();

function hostState(host: string): HostState {
  let s = hosts.get(host);
  if (!s) {
    s = { chain: Promise.resolve(), nextAt: 0 };
    hosts.set(host, s);
  }
  return s;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function acquire(host: string, ratePerMin: number | null): Promise<void> {
  const s = hostState(host);
  const turn = s.chain.then(async () => {
    const wait = s.nextAt - Date.now();
    if (wait > 0) await sleep(wait);
    s.nextAt = Date.now() + (ratePerMin ? Math.ceil(60_000 / ratePerMin) : 0);
  });
  s.chain = turn.catch(() => undefined);
  return turn;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface FetchOpts {
  /** Cache key (must not contain secrets) and the URL shown in provenance. */
  publicUrl: string;
  ttlMs: number;
  ratePerMin: number | null;
  init?: RequestInit;
  maxRetries?: number;
  timeoutMs?: number;
  /** Extra discriminator for POST bodies. */
  cacheKeyExtra?: string;
}

export interface Fetched<T> {
  body: T;
  fetchedAt: string;
  cached: boolean;
}

const inflight = new Map<string, Promise<Fetched<unknown>>>();

export async function fetchJson<T>(url: string, opts: FetchOpts): Promise<Fetched<T>> {
  const key = opts.publicUrl + (opts.cacheKeyExtra ?? "");
  const hit = cacheGet(key);
  if (hit) return { body: hit.body as T, fetchedAt: hit.fetchedAt, cached: true };
  const pending = inflight.get(key);
  if (pending) return pending as Promise<Fetched<T>>;

  const p = (async () => {
    const host = new URL(url).host;
    const retries = opts.maxRetries ?? 3;
    for (let attempt = 0; ; attempt++) {
      await acquire(host, opts.ratePerMin);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 20_000);
      let res: Response;
      try {
        res = await fetch(url, { ...opts.init, signal: ctrl.signal, cache: "no-store" });
      } catch (e) {
        clearTimeout(timer);
        if (attempt < retries) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw new HttpError(0, `network error: ${(e as Error).message}`);
      }
      clearTimeout(timer);
      if (res.status === 429 && attempt < retries) {
        const ra = Number(res.headers.get("retry-after"));
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 5000 * 2 ** attempt;
        hostState(host).nextAt = Math.max(hostState(host).nextAt, Date.now() + wait);
        continue;
      }
      if (res.status >= 500 && attempt < retries) {
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (!res.ok) {
        let msg = `HTTP ${res.status}`;
        try {
          const t = await res.text();
          msg += `: ${t.slice(0, 200)}`;
        } catch {
          /* ignore */
        }
        throw new HttpError(res.status, msg);
      }
      const body = (await res.json()) as T;
      const fetchedAt = new Date().toISOString();
      cacheSet(key, { body, fetchedAt, expires: Date.now() + opts.ttlMs });
      return { body, fetchedAt, cached: false };
    }
  })();
  inflight.set(key, p as Promise<Fetched<unknown>>);
  try {
    return await p;
  } finally {
    inflight.delete(key);
  }
}
