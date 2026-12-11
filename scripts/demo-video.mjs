// Records the demo video (1920x1080, English captions burned in) against a running Haircut server.
// Usage: node scripts/demo-video.mjs [baseUrl]   -> docs/demo/raw.webm (convert with ffmpeg, see README)
// Needs playwright-core and a Chromium (PLAYWRIGHT_CHROMIUM or the default ms-playwright path).
import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const base = process.argv[2] ?? "http://localhost:3000";
const WALLET = "86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY"; // toly.sol (see lib/presets.ts)
const exe = process.env.PLAYWRIGHT_CHROMIUM ?? path.join(os.homedir(), "AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe");
const outDir = path.resolve(import.meta.dirname, "../docs/demo");
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ executablePath: exe });
const ctx = await browser.newContext({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
  acceptDownloads: true,
  recordVideo: { dir: outDir, size: { width: 1920, height: 1080 } },
});
await ctx.addInitScript(() => {
  window.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = `
      #demo-cap { position: fixed; left: 50%; bottom: 36px; transform: translateX(-50%); z-index: 99999; max-width: 1280px;
        background: rgba(17,19,23,.92); color: #fff; font: 500 26px/1.35 "Inter Variable", system-ui, sans-serif; letter-spacing: -.01em;
        padding: 14px 26px; border-radius: 14px; text-align: center; transition: opacity .25s; pointer-events: none; }
      #demo-cap:empty { opacity: 0; }
      #demo-cap b { color: #ffb08f; font-weight: 600; }
      #demo-cursor { position: fixed; z-index: 100000; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%;
        background: rgba(31,94,255,.35); border: 2px solid #1f5eff; pointer-events: none; transition: transform .12s; }
      #demo-cursor.down { transform: scale(.7); }`;
    document.head.appendChild(style);
    const cap = document.createElement("div");
    cap.id = "demo-cap";
    document.body.appendChild(cap);
    const cur = document.createElement("div");
    cur.id = "demo-cursor";
    cur.style.left = "-40px";
    document.body.appendChild(cur);
    window.addEventListener("mousemove", (e) => { cur.style.left = e.clientX + "px"; cur.style.top = e.clientY + "px"; }, true);
    window.addEventListener("mousedown", () => cur.classList.add("down"), true);
    window.addEventListener("mouseup", () => cur.classList.remove("down"), true);
  });
});
const page = await ctx.newPage();
const wait = (ms) => page.waitForTimeout(ms);
const caption = (html) => page.evaluate((h) => { document.getElementById("demo-cap").innerHTML = h; }, html);
async function moveTo(loc) {
  const b = await loc.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 25 });
  await wait(250);
}
async function click(loc) {
  await moveTo(loc);
  await loc.click();
}

// 1. Problem
await page.goto(base);
await page.waitForSelector(".empty");
await page.mouse.move(960, 540);
await caption("Long-tail tokens show a price, but a price is not what you would get if you had to sell.");
await wait(5000);
await caption("<b>Haircut</b> answers one question: what is a Solana wallet really worth if it had to sell today?");
await wait(5000);

// 2. Paste a wallet
const input = page.getByLabel("Solana wallet address");
await click(input);
await caption("Paste any wallet. Here: <b>toly.sol</b>, a well-known public wallet (name resolved on-chain via Solana Name Service).");
await input.pressSequentially(WALLET, { delay: 22 });
await wait(800);
await click(page.getByRole("button", { name: "Analyze" }));
await caption("Balances come from Solana RPC. Each token is then sold against its real pools, listed by the CoinGecko API.");
await page.waitForSelector(".kpis", { timeout: 120000 });
await wait(4000);
await caption("Tokens are analysed in order of paper value; every figure appears as soon as it is ready.");
await page.waitForFunction(() => !document.querySelector(".progress"), null, { timeout: 300000 });
await wait(1500);

// 3. One answer
await moveTo(page.locator(".kpi").nth(0));
await caption("On paper: about <b>$15 million</b>, mostly tokens the wallet received as unsolicited airdrops.");
await wait(5000);
await moveTo(page.locator(".kpi").nth(1));
await caption("Sold into today's pools, those positions would realize a small fraction of that.");
await wait(4500);
await moveTo(page.locator(".kpi").nth(2));
await caption("The <b>conservative mark</b> takes, per token, the lower of the model and an executable Jupiter quote.");
await wait(5000);
await moveTo(page.locator(".hero"));
await caption("The hatched part of the bar is paper value that would be lost to slippage and fees.");
await wait(4500);

// 4. Token detail
await page.locator("table.t").scrollIntoViewIfNeeded();
await caption("Each position gets a liquidity class, days to exit, the largest sale under 1% impact, and risk flags.");
await page.mouse.wheel(0, 380);
await wait(5000);
const spdr = page.locator("tr.row", { hasText: "SPDR" }).first();
const row = (await spdr.count()) ? spdr : page.locator("tr.row").first();
await click(row.locator("td").first());
await page.waitForSelector(".drawer");
await caption("Open a token: paper value, the model's sell-all estimate, and an executable Jupiter quote, side by side.");
await wait(5500);
const flags = page.locator(".drawer .flaglist").first();
if (await flags.count()) {
  await moveTo(flags);
  await caption("When the model and the quote disagree, a flag says so, and names any pool CoinGecko does not list.");
  await wait(5500);
}

// 5. Proof
const body = page.locator(".drawer-body");
const liq = page.locator(".drawer h3", { hasText: "Liquidity over time" });
if (await liq.count()) {
  await liq.scrollIntoViewIfNeeded();
  await caption("Liquidity over time: daily volume across all pools and holder count, from the CoinGecko API.");
  await wait(5500);
}
const split = page.locator(".drawer h3", { hasText: "splits the sale" });
if (await split.count()) {
  await split.scrollIntoViewIfNeeded();
  await caption("The model splits the sale across pools so the last dollar earns the same everywhere.");
  await wait(5000);
}
const cal = page.locator(".drawer h3", { hasText: "observed sells" });
if (await cal.count()) {
  await cal.scrollIntoViewIfNeeded();
  await caption("Proof against real trades: the price drop of recent sells versus what the model predicts for the same size.");
  await wait(6000);
}

// 6. Provenance
await body.evaluate((el) => el.scrollTo({ top: 0, behavior: "smooth" }));
await wait(900);
const tag = page.locator(".drawer .trio .src button").last();
await click(tag);
await caption("Every number has a source: the provider, the exact endpoint and the time it was fetched.");
await wait(6000);
await page.keyboard.press("Escape");
await wait(400);
await page.keyboard.press("Escape");
await wait(800);

// 7. Export
await page.mouse.wheel(0, -2000);
const dl = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
await click(page.getByRole("button", { name: "CSV" }));
const d = await dl;
if (d) await d.saveAs(path.join(outDir, "export-sample.csv"));
await caption("Export the whole analysis as CSV or JSON, with sources and the method included.");
await wait(4500);

// 8. How Solana is used
await click(page.getByRole("tab", { name: /Method/ }));
await caption("Solana: balances via JSON-RPC (SOL, SPL Token, Token-2022). Executable check: Jupiter quote, read-only.");
await wait(6500);
await caption("Haircut never signs or sends a transaction. On-chain data: GeckoTerminal. Powered by CoinGecko API.");
await wait(6000);
await caption("");
await wait(800);

const video = page.video();
await ctx.close();
await browser.close();
const raw = path.join(outDir, "raw.webm");
fs.renameSync(await video.path(), raw);
console.log("video:", raw);
