// End-to-end check against a running Haircut server (npm run dev / npm start).
// Usage: node scripts/verify.mjs [baseUrl] [wallet ...]
// Prints paper, model and Jupiter totals per wallet and the model-vs-quote error per token.
const base = process.argv[2] ?? "http://localhost:3000";
const wallets = process.argv.slice(3).length
  ? process.argv.slice(3)
  : ["86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY", "EFAmoHKE5YekcoJHtLBenfGjcRQeG18T1ngBUxGwBsie", "HUg1XNBfdJbFDLEaMBmc2VWf6SCrBkFe11E83ktXXz3f"];
const status = await (await fetch(`${base}/api/status`)).json();
console.log(`CoinGecko plan: ${status.plan} (${status.baseUrl})`);
const usd = (n) => (n == null ? "unavailable" : `$${Math.round(n).toLocaleString("en-US")}`);
const allGaps = [];
for (const w of wallets) {
  const p = await (await fetch(`${base}/api/portfolio?wallet=${w}`)).json();
  if (p.error) {
    console.log(w, "ERROR", p.error);
    continue;
  }
  const scope = p.holdings.filter((h) => h.paperUsd != null && h.paperUsd >= 1).slice(0, status.maxTokens ?? 15);
  let paper = 0, model = 0, mark = 0, jup = 0, jupModel = 0, n = 0;
  console.log(`\n${w}: ${p.holdings.length} balances, ${scope.length} analysed`);
  for (const h of scope) {
    const r = await fetch(`${base}/api/token?mint=${h.mint}&amount=${h.amountRaw}&decimals=${h.decimals}`);
    const a = await r.json();
    if (!r.ok || a.realizableUsd == null) {
      console.log(`  ${h.symbol}: unavailable (${a.error ?? a.unavailable?.join("; ")})`);
      continue;
    }
    paper += a.paperUsd;
    model += a.realizableUsd;
    mark += a.markUsd ?? a.realizableUsd;
    const q = a.jupiter.status === "ok" ? a.jupiter.receiveUsd : a.jupiter.status === "no-route" ? 0 : a.jupiter.status === "not-applicable" ? a.realizableUsd : null;
    if (q != null) {
      jup += q;
      jupModel += a.realizableUsd;
      n++;
      if (q > 0 && a.jupiter.status === "ok") {
        allGaps.push({ sym: h.symbol, gap: (a.realizableUsd - q) / q, paper: a.paperUsd });
      }
    }
    console.log(
      `  ${String(h.symbol).padEnd(10)} paper ${usd(a.paperUsd).padStart(9)}  model ${usd(a.realizableUsd).padStart(9)}  jupiter ${(q == null ? "unavailable" : usd(q)).padStart(9)}  haircut ${(a.haircutPct * 100).toFixed(1)}%  flags ${a.flags.map((f) => f.id).join(",")}`,
    );
  }
  console.log(`  TOTAL paper ${usd(paper)} -> model ${usd(model)} (haircut ${((1 - model / paper) * 100).toFixed(1)}%), conservative mark ${usd(mark)}; Jupiter ${usd(jup)} vs model ${usd(jupModel)} on ${n} tokens`);
}
const abs = allGaps.map((g) => Math.abs(g.gap)).sort((a, b) => a - b);
if (abs.length) {
  const med = abs[Math.floor(abs.length / 2)];
  const within10 = abs.filter((x) => x <= 0.1).length;
  console.log(`\nModel vs Jupiter over ${abs.length} quoted tokens: median |gap| ${(med * 100).toFixed(1)}%, within 10%: ${within10}/${abs.length}`);
}

