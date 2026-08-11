type SteamDetails = {
  name: string; short_description?: string; header_image?: string;
  developers?: string[]; publishers?: string[]; genres?: Array<{ description: string }>;
  categories?: Array<{ description: string }>; screenshots?: Array<{ path_full: string }>;
  release_date?: { date?: string }; price_overview?: { final_formatted?: string; discount_percent?: number };
  pc_requirements?: { minimum?: string; recommended?: string }; metacritic?: { score?: number; url?: string };
  movies?: Array<{ name?: string; highlight?: boolean; hls_h264?: string }>;
};

export async function fetchSteam(appId: string) {
  const [detailsResponse, reviewsResponse] = await Promise.all([
    fetch(`https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&cc=us&l=english`, { signal: AbortSignal.timeout(10_000) }),
    fetch(`https://store.steampowered.com/appreviews/${encodeURIComponent(appId)}?json=1&language=all&purchase_type=all&num_per_page=0`, { signal: AbortSignal.timeout(10_000) }),
  ]);
  if (!detailsResponse.ok) return undefined;
  const envelope = await detailsResponse.json() as Record<string, { success: boolean; data?: SteamDetails }>;
  const data = envelope[appId]?.data;
  if (!envelope[appId]?.success || !data) return undefined;
  const reviews = reviewsResponse.ok ? await reviewsResponse.json() as { query_summary?: { review_score_desc?: string; total_positive?: number; total_reviews?: number } } : undefined;
  const logo = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/logo.png`;
  const logoResponse = await fetch(logo, { method: "HEAD", signal: AbortSignal.timeout(5_000) }).catch(() => undefined);
  return { appId, data, reviews: reviews?.query_summary, url: `https://store.steampowered.com/app/${appId}/`, logo: logoResponse?.ok ? logo : undefined };
}

export function htmlRequirements(html?: string) {
  if (!html) return [];
  const lines = html.replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]+>/g, "").replaceAll("&amp;", "&").replaceAll("&nbsp;", " ").split("\n").map((line) => line.trim()).filter(Boolean);
  return lines.map((line, index) => {
    const separator = line.indexOf(":");
    return separator > 0 ? { label: line.slice(0, separator).trim(), value: line.slice(separator + 1).trim() } : { label: index ? "Other" : "Requirements", value: line };
  });
}
