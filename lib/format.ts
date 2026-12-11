export function usd(n: number | null | undefined, opts: { compact?: boolean } = {}): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "unavailable";
  const a = Math.abs(n);
  if (opts.compact && a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (opts.compact && a >= 1e4) return `$${(n / 1e3).toFixed(1)}k`;
  const digits = a >= 100 ? 0 : a >= 1 ? 2 : 4;
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function price(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "unavailable";
  if (n >= 1) return `$${n.toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
  return `$${n.toPrecision(4)}`;
}

export function pct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "unavailable";
  return `${(n * 100).toFixed(digits)}%`;
}

export function amount(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

export function days(d: number | "never" | null): string {
  if (d === null) return "unavailable";
  if (d === "never") return "no volume";
  if (d < 1 / 24) return "< 1 hour";
  if (d < 1) return `${(d * 24).toFixed(0)} h`;
  if (d > 3650) return "> 10 years";
  return `${d.toFixed(d < 10 ? 1 : 0)} d`;
}

export function short(addr: string): string {
  return `${addr.slice(0, 4)}…${addr.slice(-4)}`;
}
