type IgdbCompany = { company?: { name?: string }; developer?: boolean; publisher?: boolean };
export type IgdbGame = {
  id: number; name: string; summary?: string; storyline?: string; first_release_date?: number;
  game_type?: number; status?: number; parent_game?: number; version_parent?: number;
  genres?: Array<{ name?: string }>; platforms?: Array<{ name?: string }>;
  involved_companies?: IgdbCompany[]; game_engines?: Array<{ name?: string }>;
  cover?: { url?: string }; screenshots?: Array<{ url?: string }>;
  videos?: Array<{ name?: string; video_id?: string }>;
  total_rating?: number; total_rating_count?: number; rating?: number; rating_count?: number;
};
type ExternalGame = { uid?: string; url?: string; name?: string };

let cachedToken: { value: string; expiresAt: number } | undefined;

async function getToken() {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const clientId = process.env.IGDB_CLIENT_ID;
  const clientSecret = process.env.IGDB_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("IGDB credentials are not configured.");
  const response = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: "client_credentials" }),
  });
  if (!response.ok) throw new Error(`Twitch authentication failed (${response.status}).`);
  const body = await response.json() as { access_token: string; expires_in: number };
  cachedToken = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return body.access_token;
}

async function request<T>(endpoint: string, body: string): Promise<T[]> {
  const clientId = process.env.IGDB_CLIENT_ID;
  if (!clientId) throw new Error("IGDB client ID is not configured.");
  const response = await fetch(`https://api.igdb.com/v4/${endpoint}`, {
    method: "POST",
    headers: { "Client-ID": clientId, Authorization: `Bearer ${await getToken()}`, "Content-Type": "text/plain" },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`IGDB ${endpoint} request failed (${response.status}).`);
  return response.json() as Promise<T[]>;
}

export async function searchIgdb(query: string) {
  const safeQuery = query.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
  const fields = "name,summary,storyline,first_release_date,game_type,status,parent_game,version_parent,genres.name,platforms.name,involved_companies.company.name,involved_companies.developer,involved_companies.publisher,game_engines.name,cover.url,screenshots.url,videos.video_id,videos.name,total_rating,total_rating_count,rating,rating_count";
  const games = await request<IgdbGame>("games", `search "${safeQuery}"; fields ${fields}; limit 20;`);
  if (!games.length) return undefined;
  const normalized = normalizeTitle(query);
  const game = selectBestGame(games, normalized);
  const externalGames = await request<ExternalGame>("external_games", `where game = ${game.id}; fields uid,url,name; limit 50;`);
  return { game, externalGames };
}

function normalizeTitle(value: string) {
  return value.normalize("NFKD").toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function selectBestGame(games: IgdbGame[], query: string) {
  const normalized = normalizeTitle(query);
  return [...games].sort((left, right) => rankGame(right, normalized) - rankGame(left, normalized))[0];
}

function rankGame(game: IgdbGame, query: string) {
  const exact = normalizeTitle(game.name) === query;
  // IGDB game_type 0 is a main game; 11 is a port. Exact titles can refer to
  // several records, so popularity and release evidence break that tie.
  const mainGame = game.game_type === 0 || game.game_type === undefined;
  const derivative = game.parent_game !== undefined || game.version_parent !== undefined || [3, 4, 5, 6, 7, 11, 12, 13, 14].includes(game.game_type ?? -1);
  return (exact ? 1_000_000 : 0)
    + (mainGame ? 100_000 : 0)
    + (derivative ? -200_000 : 0)
    + (game.first_release_date ? 10_000 : -10_000)
    + Math.min(game.total_rating_count ?? game.rating_count ?? 0, 50_000);
}

export function igdbImage(url?: string, size = "t_1080p") {
  return url ? `https:${url.replace("t_thumb", size)}` : undefined;
}
