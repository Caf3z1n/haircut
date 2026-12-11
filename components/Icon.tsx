// 16px line icons (stroke-based, currentColor). Drawn for Haircut.
const P: Record<string, string> = {
  wallet: "M3 6.5A2.5 2.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5V7M3 6.5v8A2.5 2.5 0 0 0 5.5 17h11a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 16.5 7H5.5A2.5 2.5 0 0 1 3 6.5Zm11.5 5.5h.01",
  layers: "m10 3 7 4-7 4-7-4 7-4Zm-7 7.5 7 4 7-4M3 14l7 4 7-4",
  book: "M4 4.5A1.5 1.5 0 0 1 5.5 3H16v12H5.5A1.5 1.5 0 0 0 4 16.5v-12Zm0 12A1.5 1.5 0 0 0 5.5 18H16",
  download: "M10 3v10m0 0-4-4m4 4 4-4M4 15v1.5A1.5 1.5 0 0 0 5.5 18h9a1.5 1.5 0 0 0 1.5-1.5V15",
  link: "M8.5 11.5a3 3 0 0 0 4.2 0l2.8-2.8a3 3 0 0 0-4.2-4.2l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0L4.5 11.3a3 3 0 0 0 4.2 4.2l.8-.8",
  search: "M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12Zm8 2-3.8-3.8",
  scissors: "M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Zm0 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM8 6.2 17 15M8 13.8 17 5",
  coins: "M8 8c3 0 5.5-1 5.5-2.5S11 3 8 3 2.5 4 2.5 5.5 5 8 8 8Zm-5.5-2.5v4C2.5 11 5 12 8 12s5.5-1 5.5-2.5v-4M6.5 14.5c.5.3 1 .5 1.5.5 3 0 5.5-1 5.5-2.5M13.5 9.5c2.4.2 4 1.1 4 2.2 0 1.4-2.5 2.5-5.5 2.5",
  check: "m4 10.5 4 4 8-9",
  shield: "M10 2.5 16 5v4.5c0 4-2.6 6.9-6 8-3.4-1.1-6-4-6-8V5l6-2.5Z",
  clock: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm0-10.5V10l2.5 1.5",
  close: "m5 5 10 10M15 5 5 15",
  info: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm0-4V9.5m0-3h.01",
  table: "M3 5.5A1.5 1.5 0 0 1 4.5 4h11A1.5 1.5 0 0 1 17 5.5v9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5v-9ZM3 8.5h14M8 8.5V16",
  chart: "M3 17h14M5.5 14V9m4 5V5m4 9v-3",
  plug: "M7 3v4m6-4v4M5 7h10v2.5a5 5 0 0 1-10 0V7Zm5 7.5V18",
};

export function Icon({ name, size = 16, className }: { name: keyof typeof P | string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={P[name] ?? P.info} />
    </svg>
  );
}
