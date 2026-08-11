import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import type { Game } from "../data/game.js";

// `skybridge dev` runs the server straight from `src/*.ts` via tsx, while
// production runs the compiled `dist/*.js` — so the worker script needs a
// different node invocation (and extension) in each case, since a production
// node_modules has no tsx and dev's src/ has no compiled sibling .js file.
export function nintendoWorkerArgs(currentFileUrl: string, title: string): string[] {
  const currentFile = fileURLToPath(currentFileUrl);
  const isTs = currentFile.endsWith(".ts");
  const workerPath = path.join(path.dirname(currentFile), `nintendo-search-worker.${isTs ? "ts" : "js"}`);
  return isTs ? ["--import", "tsx", workerPath, title] : [workerPath, title];
}

type ExternalStore = { url?: string; name?: string };

const execFileAsync = promisify(execFile);

export async function fetchHtml(url: string) {
  const response = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 (compatible; GameScope/0.2; +https://example.invalid/gamescope)", "accept-language": "en-US,en;q=0.9" },
    redirect: "follow",
    signal: AbortSignal.timeout(12_000),
  });
  return response.ok ? response.text() : undefined;
}

// Nintendo's search results are populated by client-side JS after load, unlike
// product pages (server-rendered) or AllKeyShop's own search (present in the
// initial HTML) — so finding the product URL genuinely requires a real browser.
//
// That runs in a separate child process rather than an in-process Playwright
// call: `playwright`/`playwright-core` have dynamic requires that esbuild
// can't resolve statically, which would break skybridge's build (it always
// bundles a Vercel Edge Function output, even though we deploy via Docker).
// Isolating it in its own script keeps "playwright" out of the server's
// static import graph entirely.
async function findNintendoStoreUrl(title: string): Promise<{ url: string; html: string } | undefined> {
  const url = await execFileAsync(process.execPath, nintendoWorkerArgs(import.meta.url, title), { timeout: 20_000 })
    .then(({ stdout }) => JSON.parse(stdout.trim() || "null") as string | null)
    .catch(() => null);
  if (!url) return undefined;
  const html = await fetchHtml(url).catch(() => undefined);
  return html ? { url, html } : undefined;
}

export function firstUsdPrice(html: string) {
  const preferred = [...html.matchAll(/(?:formattedPrice|currentPrice|salePrice|price)[^$]{0,80}\$\s?(\d{1,3}(?:\.\d{2}))/gi)].map((match) => Number(match[1]));
  const jsonUsd = [
    ...[...html.matchAll(/"priceCurrency"\s*:\s*"USD"\s*,\s*"?[a-zA-Z]*[pP]rice"?\s*:\s*"?(\d{1,3}(?:\.\d{2}))"?/g)].map((match) => Number(match[1])),
    ...[...html.matchAll(/"?[a-zA-Z]*[pP]rice"?\s*:\s*"?(\d{1,3}(?:\.\d{2}))"?\s*,\s*"priceCurrency"\s*:\s*"USD"/g)].map((match) => Number(match[1])),
  ];
  const fallback = [...html.matchAll(/\$\s?(\d{1,3}(?:\.\d{2}))/g)].map((match) => Number(match[1]));
  const candidates = [...preferred, ...jsonUsd, ...fallback].filter((price) => price >= 4.99 && price <= 199.99);
  return candidates.length ? `$${candidates[0].toFixed(2)}` : undefined;
}

export async function scrapeStorePrices(title: string, externalStores: ExternalStore[], platforms: string[] = []): Promise<Game["prices"]> {
  const results: Game["prices"] = [];
  const officialStores = externalStores.filter((store) => /store\.playstation\.com|xbox\.com\/.*\/games\/store|nintendo\.com\/.*\/store\/products/i.test(store.url ?? ""));
  const officialPages = await Promise.all(officialStores.map(async (store) => ({ store, html: store.url ? await fetchHtml(store.url).catch(() => undefined) : undefined })));

  // IGDB's external_games data doesn't reliably include Nintendo eShop URLs
  // (confirmed missing even for well-established titles), so when a game is on
  // Switch and IGDB gave us no Nintendo link, fall back to a live site search.
  if (!officialStores.some((store) => /nintendo\.com/i.test(store.url ?? "")) && platforms.some((platform) => /nintendo|switch/i.test(platform))) {
    const nintendoMatch = await findNintendoStoreUrl(title).catch(() => undefined);
    if (nintendoMatch) officialPages.push({ store: { url: nintendoMatch.url, name: title }, html: nintendoMatch.html });
  }

  for (const { store, html } of officialPages) {
    if (!store.url || !html || !officialProductMatches(title, store.name, html)) continue;
    const price = firstUsdPrice(html);
    const identity = officialStoreIdentity(store.url);
    if (price && identity) results.push({ store: identity.store, price, discount: "Live US storefront", url: store.url, platform: identity.platform, edition: "Base game", currency: "USD", provenance: "official" });
  }

  const slug = title.toLocaleLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const searchUrl = `https://www.allkeyshop.com/blog/catalogue/search-${encodeURIComponent(slug)}/`;
  const searchHtml = await fetchHtml(searchUrl).catch(() => undefined);
  if (searchHtml) {
    const links = selectBaseGamePriceLinks(title, searchHtml);
    const pages = await Promise.all(links.map(async (url) => {
      const usdUrl = url.replace(/\/blog\/(?:en-[a-z]{2}\/)?/i, "/blog/en-us/");
      return { url: usdUrl, html: await fetchHtml(usdUrl).catch(() => undefined) };
    }));
    for (const page of pages) {
      if (!page.html) continue;
      const price = firstUsdPrice(page.html);
      if (!price) continue;
      const platform = allKeyShopPlatform(page.url);
      results.push({ store: `AllKeyShop · ${platform}`, price, discount: "Lowest visible base-game comparison", url: page.url, platform, edition: "Base game", currency: "USD", provenance: "comparison" });
    }
  }
  return results;
}

function officialStoreIdentity(url: string) {
  if (/store\.playstation\.com/i.test(url)) return { store: "PlayStation Store", platform: "PlayStation" };
  if (/xbox\.com/i.test(url)) return { store: "Xbox Store", platform: "Xbox" };
  if (/nintendo\.com/i.test(url)) return { store: "Nintendo eShop", platform: "Nintendo Switch" };
  return undefined;
}

function decodedPageTitle(html: string) {
  const raw = html.match(/"@type"\s*:\s*\[?"?(?:VideoGame|Product)"?[^}]*?"name"\s*:\s*"([^"]+)"/i)?.[1]
    ?? html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i)?.[1]
    ?? html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1];
  return raw?.replaceAll("&amp;", "&").replaceAll("&#39;", "'").replaceAll("&quot;", '"').trim();
}

export function officialProductMatches(title: string, externalName: string | undefined, html: string) {
  // Strip trademark/registered symbols before NFKD: Unicode decomposes "™"
  // into the bare letters "TM" glued onto the preceding word with no
  // separator (e.g. "Odyssey™" → "odysseytm"), which silently breaks the
  // match — and Nintendo's official copy uses "™" on nearly every title.
  const normalize = (value: string) => value.replace(/[™®]/g, "").normalize("NFKD").toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const expected = normalize(title);
  const candidates = [externalName, decodedPageTitle(html)].filter(Boolean).map((value) => normalize(value!));
  const forbidden = /\b(dlc|season pass|expansion|upgrade|bundle|collection|deluxe|premium|ultimate|account|coins?|points?|add on)\b/;
  return candidates.some((candidate) => (candidate === expected || candidate.startsWith(`${expected} standard edition`) || candidate.startsWith(`${expected} xbox`) || candidate.startsWith(`${expected} playstation`) || candidate.startsWith(`${expected} nintendo switch`)) && !forbidden.test(candidate));
}

export function allKeyShopPlatform(url: string) {
  if (/nintendo-switch/i.test(url)) return "Switch";
  if (/ps5/i.test(url)) return "PS5";
  if (/xbox/i.test(url)) return "Xbox";
  return "PC";
}

export function selectBaseGamePriceLinks(title: string, html: string) {
  const slug = title.toLocaleLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const escapedSlug = slug.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const exactProduct = new RegExp(`/buy-${escapedSlug}-(?:cd-key|xbox(?:-series)?|ps5|nintendo-switch(?:-2)?)-compare-prices/$`, "i");
  return [...new Set([...html.matchAll(/https:\/\/www\.allkeyshop\.com\/blog\/[^\s"'<>]+compare-prices\//gi)].map((match) => match[0]))]
    .filter((url) => exactProduct.test(new URL(url).pathname))
    .filter((url) => !/account|season-pass|dlc|upgrade|expansion|pack|edition/i.test(url))
    .slice(0, 4);
}

export async function scrapeCrossplayPlatforms(title: string): Promise<{ platforms: string[]; source?: string }> {
  // Official publisher documentation is used only where an exact-title source
  // is known. We do not infer platform compatibility from the release list.
  if (title.toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim() !== "mortal kombat 1") return { platforms: [] };
  return {
    platforms: ["PC (Steam)", "PC (Epic Games Store)", "PlayStation 5", "Xbox Series X|S"],
    source: "https://mortalkombatgamessupport.wbgames.com/hc/en-us/articles/23618817821203-Mortal-Kombat-1-Krossplay-Kross-Progression-FAQ",
  };
}

export async function scrapeRatingsAndGenres(title: string): Promise<{ ratings: Game["ratings"]; genres: string[] }> {
  const ratings: Game["ratings"] = [];
  const genres: string[] = [];
  const slug = title.toLocaleLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  const wikidataSearch = await fetch(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(title)}&language=en&format=json&limit=5&origin=*`, { signal: AbortSignal.timeout(10_000) }).then((response) => response.ok ? response.json() : undefined).catch(() => undefined) as { search?: Array<{ id: string; label: string }> } | undefined;
  const entity = wikidataSearch?.search?.find((item) => item.label.toLocaleLowerCase() === title.toLocaleLowerCase()) ?? wikidataSearch?.search?.[0];
  if (entity) {
    const entityData = await fetch(`https://www.wikidata.org/wiki/Special:EntityData/${entity.id}.json`, { signal: AbortSignal.timeout(10_000) }).then((response) => response.ok ? response.json() : undefined).catch(() => undefined) as { entities?: Record<string, { claims?: Record<string, Array<{ mainsnak?: { datavalue?: { value?: string } } }>> }> } | undefined;
    const openCriticId = entityData?.entities?.[entity.id]?.claims?.P2864?.[0]?.mainsnak?.datavalue?.value;
    if (openCriticId) {
      const url = `https://opencritic.com/game/${openCriticId}/${slug}`;
      const html = await fetchHtml(url).catch(() => undefined);
      const score = html?.match(/ratingValue"\s*:\s*(\d+(?:\.\d+)?)/i)?.[1] ?? html?.match(/topCriticScore&q;:(\d+(?:\.\d+)?)/i)?.[1];
      const recommended = html?.match(/percentRecommended&q;:(\d+(?:\.\d+)?)/i)?.[1];
      const reviews = html?.match(/numReviews&q;:(\d+)/i)?.[1];
      if (score) ratings.push({ source: "OpenCritic", score: String(Math.round(Number(score))), label: [recommended && `${Math.round(Number(recommended))}% recommended`, reviews && `${reviews} reviews`].filter(Boolean).join(" · ") || undefined, url });
    }
  }

  const allKeyShopUrl = `https://www.allkeyshop.com/blog/en-us/buy-${encodeURIComponent(slug)}-cd-key-compare-prices/`;
  const allKeyShopHtml = await fetchHtml(allKeyShopUrl).catch(() => undefined);
  if (allKeyShopHtml) {
    if (/\bhorror\b/i.test(allKeyShopHtml)) genres.push("Horror");
    const ignUrl = [...allKeyShopHtml.matchAll(/https:\/\/www\.ign\.com\/articles\/[^"' ]+/gi)].map((match) => match[0]).find((url) => /review/i.test(url) && url.toLocaleLowerCase().includes(slug));
    if (ignUrl) {
      const ignHtml = await fetchHtml(ignUrl).catch(() => undefined);
      const score = ignHtml?.match(/ratingValue"\s*:\s*(\d+(?:\.\d+)?)/i)?.[1];
      if (score) ratings.push({ source: "IGN", score: `${score}/10`, label: "Review score", url: ignUrl });
    }
  }
  return { ratings, genres };
}
