import { McpServer } from "skybridge/server";
import { z } from "zod";
import { gameOutputSchema } from "./data/game.js";
import { fetchLiveGame } from "./providers/game.js";

try { process.loadEnvFile(); } catch { /* Production environments inject variables directly. */ }

const server = new McpServer(
  { name: "gamescope", version: "0.2.0" },
  { capabilities: {} },
).registerTool(
  {
    name: "get-game-details",
    description: "Search live game sources and display an interactive GameScope card with every successfully retrieved section.",
    inputSchema: { query: z.string().min(1).describe("The video game title to search for.") },
    outputSchema: gameOutputSchema,
    annotations: { title: "Get game details", readOnlyHint: true, destructiveHint: false, openWorldHint: true },
    _meta: { "openai/toolInvocation/invoking": "Searching live game sources…", "openai/toolInvocation/invoked": "Live game information ready." },
    view: {
      component: "game-details",
      description: "Live game-information dashboard with media, multiplayer, ratings, prices and PC requirements when available.",
      csp: {
        connectDomains: ["https://video.akamai.steamstatic.com"],
        resourceDomains: ["https://images.igdb.com", "https://*.steamstatic.com", "https://video.akamai.steamstatic.com"],
        redirectDomains: ["https://www.youtube.com", "https://store.steampowered.com", "https://store.playstation.com", "https://www.xbox.com", "https://www.nintendo.com", "https://www.allkeyshop.com", "https://www.igdb.com", "https://www.metacritic.com", "https://www.gog.com"],
      },
    },
  },
  async ({ query }) => {
    const normalizedQuery = query.trim();
    try {
      const game = await fetchLiveGame(normalizedQuery);
      if (!game) return { content: [{ type: "text" as const, text: `No live game result was found for “${normalizedQuery}”.` }], isError: true };
      return {
        structuredContent: { game },
        content: [{ type: "text" as const, text: `GameScope loaded live details for ${game.title}.` }],
        isError: false,
      };
    } catch (error) {
      console.error("GameScope live lookup failed", error);
      return { content: [{ type: "text" as const, text: "GameScope could not reach its live data providers. Please try again." }], isError: true };
    }
  },
);

export default await server.run();
export type AppType = typeof server;
