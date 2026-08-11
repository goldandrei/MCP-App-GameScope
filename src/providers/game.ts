import type { Game } from "../data/game.js";
import { igdbImage, searchIgdb } from "./igdb.js";
import { fetchSteam, htmlRequirements } from "./steam.js";
import { scrapeCrossplayPlatforms, scrapeRatingsAndGenres, scrapeStorePrices } from "./scrapers.js";
import { TtlCache } from "./cache.js";

const gameCache = new TtlCache<Game | undefined>(5 * 60_000, 100);

function decodeText(value?: string) {
  return value?.replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#39;", "'").replaceAll("&lt;", "<").replaceAll("&gt;", ">");
}

export async function fetchLiveGame(query: string): Promise<Game | undefined> {
  return gameCache.getOrLoad(query, () => fetchUncachedGame(query));
}

async function fetchUncachedGame(query: string): Promise<Game | undefined> {
  const startedAt = Date.now();
  const result = await searchIgdb(query);
  if (!result) return undefined;
  const { game, externalGames } = result;
  const steamExternal = externalGames.find((item) => item.url?.includes("store.steampowered.com/app/"));
  const steamId = steamExternal?.uid ?? steamExternal?.url?.match(/\/app\/(\d+)/)?.[1];
  const steam = steamId ? await observed("steam", query, () => fetchSteam(steamId), undefined) : undefined;
  const platformNames = game.platforms?.map((item) => item.name).filter(Boolean) as string[] ?? [];
  const [scrapedPrices, supplemental, crossplayDetails] = await Promise.all([
    observed("prices", query, () => scrapeStorePrices(game.name, externalGames, platformNames), []),
    observed("ratings-genres", query, () => scrapeRatingsAndGenres(game.name), { ratings: [], genres: [] }),
    observed("crossplay", query, () => scrapeCrossplayPlatforms(game.name), { platforms: [] } as { platforms: string[]; source?: string }),
  ]);
  const companies = game.involved_companies ?? [];
  const developers = companies.filter((item) => item.developer).map((item) => item.company?.name).filter(Boolean) as string[];
  const publishers = companies.filter((item) => item.publisher).map((item) => item.company?.name).filter(Boolean) as string[];
  const screenshots = (game.screenshots ?? []).map((item) => igdbImage(item.url, "t_1080p")).filter(Boolean) as string[];
  const trailer = game.videos?.find((video) => /gameplay/i.test(video.name ?? "")) ?? game.videos?.[0];
  const steamTrailer = steam?.data.movies?.find((movie) => /gameplay/i.test(movie.name ?? "")) ?? steam?.data.movies?.find((movie) => movie.highlight && !/dlc|expansion|pack/i.test(movie.name ?? ""));
  const categories = steam?.data.categories?.map((item) => item.description) ?? [];
  const ratings: Game["ratings"] = [];
  if (steam?.reviews?.total_reviews) {
    const percent = Math.round((steam.reviews.total_positive ?? 0) / steam.reviews.total_reviews * 100);
    ratings.push({ source: "Steam", score: `${percent}%`, label: `${steam.reviews.review_score_desc ?? "User reviews"} · ${steam.reviews.total_reviews.toLocaleString()} reviews`, url: steam.url });
  }
  if (steam?.data.metacritic?.score) ratings.push({ source: "Metacritic", score: String(steam.data.metacritic.score), label: "PC critic score", url: steam.data.metacritic.url });
  if (game.total_rating && game.total_rating_count) ratings.push({ source: "IGDB", score: String(Math.round(game.total_rating)), label: `${game.total_rating_count} ratings` });
  ratings.push(...supplemental.ratings);
  const prices: Game["prices"] = [];
  if (steam?.data.price_overview?.final_formatted) prices.push({ store: "Steam", price: steam.data.price_overview.final_formatted, discount: steam.data.price_overview.discount_percent ? `${steam.data.price_overview.discount_percent}% off` : undefined, url: steam.url, platform: "PC", edition: "Base game", currency: "USD", provenance: "official" });
  prices.push(...scrapedPrices);
  const sources = ["https://www.igdb.com/", ...externalGames.map((item) => item.url), steam?.url, crossplayDetails.source].filter(Boolean) as string[];
  const onlineCoop = categories.some((value) => /online co-op/i.test(value));
  const localCoop = categories.some((value) => /shared\/split screen co-op|local co-op/i.test(value));
  const onlinePvp = categories.some((value) => /online pvp/i.test(value));
  const localPvp = categories.some((value) => /shared\/split screen pvp|local pvp/i.test(value));
  const sharedScreen = categories.some((value) => /shared\/split screen/i.test(value));
  const crossplay = categories.some((value) => /cross-platform multiplayer/i.test(value));
  const multiplayerKnown = categories.some((value) => /multiplayer|co-op/i.test(value));

  const output: Game = {
    title: decodeText(steam?.data.name ?? game.name) ?? game.name,
    tagline: decodeText(steam?.data.short_description),
    summary: decodeText(game.summary ?? game.storyline),
    releaseDate: game.first_release_date ? new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(game.first_release_date * 1000)) : steam?.data.release_date?.date,
    developer: developers.join(", ") || steam?.data.developers?.join(", "),
    publisher: publishers.join(", ") || steam?.data.publishers?.join(", "),
    engine: game.game_engines?.map((item) => item.name).filter(Boolean).join(", ") || undefined,
    genres: [...new Set([...(game.genres?.map((item) => item.name).filter(Boolean) as string[] ?? []), ...supplemental.genres])],
    platforms: platformNames,
    media: {
      hero: steam?.data.header_image ?? igdbImage(game.cover?.url, "t_cover_big"),
      logo: steam?.logo,
      screenshots: steam?.data.screenshots?.map((item) => item.path_full) ?? screenshots,
      trailer: trailer?.video_id ? { title: steamTrailer?.name ?? trailer.name ?? "Official trailer", url: `https://www.youtube.com/watch?v=${trailer.video_id}`, streamUrl: steamTrailer?.hls_h264 } : steamTrailer?.hls_h264 && steam ? { title: steamTrailer.name ?? "Official trailer", url: steam.url, streamUrl: steamTrailer.hls_h264 } : undefined,
    },
    multiplayer: multiplayerKnown ? {
      onlineCoop: onlineCoop || undefined,
      localCoop: localCoop || undefined,
      onlinePvp: onlinePvp || undefined,
      localPvp: localPvp || undefined,
      sharedScreen: sharedScreen || undefined,
      crossplay: crossplay || undefined,
      crossplayPlatforms: crossplay ? crossplayDetails.platforms : [],
    } : undefined,
    ratings,
    prices,
    systemRequirements: steam?.data.pc_requirements ? { minimum: htmlRequirements(steam.data.pc_requirements.minimum), recommended: htmlRequirements(steam.data.pc_requirements.recommended) } : undefined,
    retrievedAt: new Date().toISOString(),
    sources: [...new Set(sources)],
  };
  console.info(JSON.stringify({ event: "gamescope.lookup", query, resolvedTitle: output.title, durationMs: Date.now() - startedAt, sources: output.sources.length, ratings: output.ratings.length, prices: output.prices.length, screenshots: output.media.screenshots.length, hasTrailer: Boolean(output.media.trailer?.streamUrl) }));
  return output;
}

async function observed<T>(provider: string, query: string, run: () => Promise<T>, fallback: T): Promise<T> {
  const startedAt = Date.now();
  try {
    const value = await run();
    console.info(JSON.stringify({ event: "gamescope.provider", provider, query, status: "ok", durationMs: Date.now() - startedAt }));
    return value;
  } catch (error) {
    console.warn(JSON.stringify({ event: "gamescope.provider", provider, query, status: "failed", durationMs: Date.now() - startedAt, error: error instanceof Error ? error.message : String(error) }));
    return fallback;
  }
}
