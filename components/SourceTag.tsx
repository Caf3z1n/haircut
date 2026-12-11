"use client";
import { useEffect, useRef, useState } from "react";
import type { Source } from "@/lib/types";

const PROVIDER: Record<Source["provider"], string> = {
  coingecko: "CoinGecko API (onchain)",
  "solana-rpc": "Solana JSON-RPC",
  jupiter: "Jupiter quote API",
};

/** Small "source" marker; click to see the exact endpoint and fetch time of a figure. */
export function SourceTag({ source, sources, label }: { source?: Source | null; sources?: (Source | undefined | null)[]; label?: string }) {
  const list = (sources ?? [source]).filter(Boolean) as Source[];
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  if (list.length === 0) return null;
  return (
    <span className="src" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button aria-label={`Source of ${label ?? "this figure"}`} title="Source" onClick={() => setOpen((o) => !o)}>
        ⓘ
      </button>
      {open && (
        <span className="pop" role="dialog">
          {label && <b>{label}</b>}
          {list.map((s, i) => (
            <span key={i} style={{ display: "block", marginTop: i || label ? 8 : 0 }}>
              <span className="muted">{PROVIDER[s.provider]}</span>
              <span className="row2" style={{ display: "block" }}>
                <code>{s.endpoint}</code>
              </span>
              <span className="row2" style={{ display: "block" }}>
                <code className="muted">{s.url}</code>
              </span>
              <span className="row2 muted" style={{ display: "block" }}>
                fetched {new Date(s.fetchedAt).toLocaleString()} {s.cached ? "(served from Haircut cache)" : ""}
              </span>
            </span>
          ))}
          {list.some((s) => s.provider === "coingecko") && (
            <span className="row2" style={{ display: "block", marginTop: 8 }}>
              Data by{" "}
              <a href="https://www.coingecko.com/en/api?utm_source=haircut&utm_medium=referral" target="_blank" rel="noreferrer">
                CoinGecko API
              </a>
            </span>
          )}
        </span>
      )}
    </span>
  );
}
