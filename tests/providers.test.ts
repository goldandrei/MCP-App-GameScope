import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { selectBestGame, type IgdbGame } from "../src/providers/igdb.js";
import { allKeyShopPlatform, firstUsdPrice, nintendoWorkerArgs, officialProductMatches, selectBaseGamePriceLinks } from "../src/providers/scrapers.js";
import { TtlCache } from "../src/providers/cache.js";

test("main released game outranks an exact-title cancelled port", () => {
  const games: IgdbGame[] = [
    { id: 2, name: "Quake", game_type: 11, summary: "A cancelled Game Boy Advance port." },
    { id: 1, name: "Quake", game_type: 0, first_release_date: 835401600, total_rating_count: 1200 },
  ];
  assert.equal(selectBestGame(games, "Quake").id, 1);
});

test("exact base title outranks similarly named editions", () => {
  const games: IgdbGame[] = [
    { id: 3, name: "Mortal Kombat 1: Khaos Reigns", game_type: 10, total_rating_count: 5000 },
    { id: 4, name: "Mortal Kombat 1", game_type: 0, first_release_date: 1695081600 },
  ];
  assert.equal(selectBestGame(games, "Mortal Kombat 1").id, 4);
});

test("AllKeyShop selection keeps base products and excludes DLC and editions", () => {
  const urls = [
    "https://www.allkeyshop.com/blog/buy-mortal-kombat-1-cd-key-compare-prices/",
    "https://www.allkeyshop.com/blog/buy-mortal-kombat-1-xbox-series-compare-prices/",
    "https://www.allkeyshop.com/blog/buy-mortal-kombat-1-ps5-compare-prices/",
    "https://www.allkeyshop.com/blog/buy-mortal-kombat-1-khaos-reigns-dlc-compare-prices/",
    "https://www.allkeyshop.com/blog/buy-mortal-kombat-11-cd-key-compare-prices/",
  ];
  assert.deepEqual(selectBaseGamePriceLinks("Mortal Kombat 1", urls.join("\n")), urls.slice(0, 3));
});

test("AllKeyShop selection keeps Switch and Switch 2 listings, still excludes DLC and season passes", () => {
  const urls = [
    "https://www.allkeyshop.com/blog/buy-reanimal-cd-key-compare-prices/",
    "https://www.allkeyshop.com/blog/buy-reanimal-xbox-series-compare-prices/",
    "https://www.allkeyshop.com/blog/buy-reanimal-ps5-compare-prices/",
    "https://www.allkeyshop.com/blog/buy-reanimal-nintendo-switch-2-compare-prices/",
    "https://www.allkeyshop.com/blog/buy-reanimal-season-pass-cd-key-compare-prices/",
  ];
  assert.deepEqual(selectBaseGamePriceLinks("Reanimal", urls.join("\n")), urls.slice(0, 4));
});

test("allKeyShopPlatform labels a Nintendo Switch 2 comparison URL as Switch, not PC", () => {
  assert.equal(allKeyShopPlatform("https://www.allkeyshop.com/blog/en-us/buy-reanimal-nintendo-switch-2-compare-prices/"), "Switch");
  assert.equal(allKeyShopPlatform("https://www.allkeyshop.com/blog/en-us/buy-hollow-knight-nintendo-switch-compare-prices/"), "Switch");
  assert.equal(allKeyShopPlatform("https://www.allkeyshop.com/blog/en-us/buy-reanimal-ps5-compare-prices/"), "PS5");
  assert.equal(allKeyShopPlatform("https://www.allkeyshop.com/blog/en-us/buy-reanimal-xbox-series-compare-prices/"), "Xbox");
  assert.equal(allKeyShopPlatform("https://www.allkeyshop.com/blog/en-us/buy-reanimal-cd-key-compare-prices/"), "PC");
});

test("nintendoWorkerArgs runs the .ts worker through tsx in dev, and the compiled .js directly in production", () => {
  const devDir = path.resolve(path.sep, "app", "src", "providers");
  const prodDir = path.resolve(path.sep, "app", "dist", "providers");
  const devFile = pathToFileURL(path.join(devDir, "scrapers.ts")).toString();
  const prodFile = pathToFileURL(path.join(prodDir, "scrapers.js")).toString();
  assert.deepEqual(nintendoWorkerArgs(devFile, "Reanimal"), ["--import", "tsx", path.join(devDir, "nintendo-search-worker.ts"), "Reanimal"]);
  assert.deepEqual(nintendoWorkerArgs(prodFile, "Reanimal"), [path.join(prodDir, "nintendo-search-worker.js"), "Reanimal"]);
});

test("official validation ignores trademark symbols in the product name (Nintendo's official copy)", () => {
  const html = `<script type="application/ld+json">{"@graph":[{"@type":["VideoGame","Product"],"name":"Super Mario Odyssey™"}]}</script>`;
  assert.equal(officialProductMatches("Super Mario Odyssey", undefined, html), true);
});

test("cache coalesces concurrent requests and normalizes keys", async () => {
  const cache = new TtlCache<number>(60_000);
  let calls = 0;
  const load = async () => ++calls;
  const values = await Promise.all([cache.getOrLoad(" Quake ", load), cache.getOrLoad("quake", load)]);
  assert.deepEqual(values, [1, 1]);
  assert.equal(calls, 1);
});

test("firstUsdPrice reads schema.org JSON-LD price with no dollar sign (Nintendo eShop layout)", () => {
  const html = `<script type="application/ld+json">{"offers":{"@type":"Offer","priceCurrency":"USD","price":"79.99"}}</script>`;
  assert.equal(firstUsdPrice(html), "$79.99");
});

test("firstUsdPrice reads JSON price fields with currency after price (PlayStation Store layout)", () => {
  const html = `<script id="__NEXT_DATA__">{"price":{"basePrice":"59.99","priceCurrency":"USD"}}</script>`;
  assert.equal(firstUsdPrice(html), "$59.99");
});

test("official validation accepts base games and rejects editions, sequels and DLC", () => {
  assert.equal(officialProductMatches("Mortal Kombat 1", "Mortal Kombat 1", "<title>Mortal Kombat 1 | Xbox</title>"), true);
  assert.equal(officialProductMatches("Mortal Kombat 1", "Mortal Kombat 11", "<title>Mortal Kombat 11</title>"), false);
  assert.equal(officialProductMatches("Mortal Kombat 1", "Mortal Kombat 1: Khaos Reigns DLC", "<title>Khaos Reigns</title>"), false);
  assert.equal(officialProductMatches("Quake", "Quake Deluxe Edition", "<title>Quake Deluxe Edition</title>"), false);
});

test("official validation reads the schema.org product name on Nintendo's marketing-styled page titles", () => {
  const html = `<title>REANIMAL for Nintendo Switch 2 - Nintendo Official Site</title><script type="application/ld+json">{"@graph":[{"@type":["VideoGame","Product"],"name":"REANIMAL"}]}</script>`;
  assert.equal(officialProductMatches("REANIMAL", undefined, html), true);
});
