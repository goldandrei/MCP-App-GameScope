// Standalone entry point — invoked via child_process, never imported by the
// server. See the comment on findNintendoStoreUrl in scrapers.ts for why.
import { chromium } from "playwright";
import { fetchHtml, officialProductMatches } from "./scrapers.js";

const title = process.argv[2];

async function findProductUrl(gameTitle: string): Promise<string | undefined> {
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    await page.goto(`https://www.nintendo.com/us/search/?q=${encodeURIComponent(gameTitle)}`, { waitUntil: "networkidle", timeout: 15_000 });
    const hrefs = [...new Set(await page.$$eval("a[href*='/store/products/']", (anchors) => anchors.map((a) => a.getAttribute("href")).filter((href): href is string => Boolean(href))))];
    for (const href of hrefs.slice(0, 6)) {
      const url = new URL(href, "https://www.nintendo.com").toString();
      const html = await fetchHtml(url).catch(() => undefined);
      if (html && officialProductMatches(gameTitle, undefined, html)) return url;
    }
    return undefined;
  } finally {
    await browser.close();
  }
}

const result = title ? await findProductUrl(title).catch(() => undefined) : undefined;
console.log(JSON.stringify(result ?? null));
