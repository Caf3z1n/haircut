"use client";
import { useEffect, useRef, useState } from "react";
import type { Source } from "@/lib/types";
import { CG_API_URL } from "./Attribution";

const PROVIDER: Record<Source["provider"], string> = {
  coingecko: "CoinGecko API · onchain",
  "solana-rpc": "Solana JSON-RPC",
  jupiter: "Jupiter quote API",
};

/** Small "source" marker; click to see the exact endpoint, URL and fetch time behind a figure. */
export function SourceTag({ source, sources, label }: { source?: Source | null; sources?: (Source | undefined | null)[]; label?: string }) {
  const list = (sources ?? [source]).filter(Boolean) as Source[];
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]);
  if (list.length === 0) return null;
  return (
    <span className="src" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button aria-label={`Source of ${label ?? "this figure"}`} aria-expanded={open} title="Where this number comes from" onClick={() => setOpen((o) => !o)}>
        <svg width="12" height="12" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <circle cx="10" cy="10" r="7.2" />
          <path d="M10 13.5V9.5M10 6.6h.01" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <span className="pop" role="dialog" aria-label={label ?? "Source"}>
          {label && <b style={{ display: "block", marginBottom: 2 }}>{label}</b>}
          {list.map((s, i) => (
            <span key={i} style={{ display: "block", marginTop: i ? 10 : 4 }}>
              <span className="label" style={{ color: "var(--muted)" }}>{PROVIDER[s.provider]}</span>
              <span className="ep">
                <code style={{ fontWeight: 600 }}>{s.endpoint}</code>
                <code style={{ display: "block", color: "var(--muted)", marginTop: 3 }}>{s.url}</code>
              </span>
              <span style={{ display: "block", marginTop: 5, color: "var(--muted)" }}>
                Fetched {new Date(s.fetchedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "medium" })}
                {s.cached ? " · served from Haircut cache" : ""}
              </span>
            </span>
          ))}
          {list.some((s) => s.provider === "coingecko") && (
            <span style={{ display: "block", marginTop: 8 }}>
              Powered by{" "}
              <a href={CG_API_URL} target="_blank" rel="noreferrer">
                CoinGecko API
              </a>
            </span>
          )}
        </span>
      )}
    </span>
  );
}
