// Captures the README screenshots against a running Haircut server.
// Usage: node scripts/screenshots.mjs [baseUrl]   -> docs/screenshots/*.png
import { chromium } from "playwright-core";
import os from "node:os";
import path from "node:path";

const base = process.argv[2] ?? "http://localhost:3000";
const exe = process.env.PLAYWRIGHT_CHROMIUM ?? path.join(os.homedir(), "AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe");
const out = path.resolve(import.meta.dirname, "../docs/screenshots");
const browser = await chromium.launch({ executablePath: exe });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })).newPage();

async function load(wallet) {
  await page.goto(`${base}/?wallet=${wallet}`);
  await page.waitForSelector(".kpis", { timeout: 120000 });
  await page.waitForFunction(() => !document.querySelector(".progress"), null, { timeout: 300000 });
  await page.waitForTimeout(800);
}
const shot = (name) => page.screenshot({ path: path.join(out, name) });

await load("86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY");
await shot("1-overview.png");
await page.locator("tr.row", { hasText: "SPDR" }).first().locator("td").first().click();
await page.waitForSelector(".drawer");
await page.waitForTimeout(600);
await shot("2-token-detail.png");
await page.locator(".drawer .trio .src button").last().click();
await page.waitForTimeout(400);
await shot("3-provenance.png");
await page.keyboard.press("Escape");
await page.keyboard.press("Escape");

await load("HUg1XNBfdJbFDLEaMBmc2VWf6SCrBkFe11E83ktXXz3f");
await shot("4-mixed-long-tail.png");
const cal = page.locator("tr.row").first();
await cal.locator("td").first().click();
await page.waitForSelector(".drawer");
await page.locator(".drawer h3", { hasText: "observed sells" }).scrollIntoViewIfNeeded().catch(() => undefined);
await page.waitForTimeout(500);
await shot("5-calibration.png");
await page.keyboard.press("Escape");
await page.getByRole("tab", { name: /Method/ }).click();
await page.waitForTimeout(400);
await shot("6-method.png");
await browser.close();
console.log("saved to", out);
