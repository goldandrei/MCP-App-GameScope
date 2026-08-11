import { z } from "zod";

const ratingSchema = z.object({ source: z.string(), score: z.string(), label: z.string().optional(), url: z.string().url().optional() });
const priceSchema = z.object({
  store: z.string(), price: z.string(), discount: z.string().optional(), url: z.string().url().optional(),
  platform: z.string().optional(), edition: z.string().optional(), currency: z.string().optional(),
  provenance: z.enum(["official", "comparison"]),
});
const requirementSchema = z.object({ label: z.string(), value: z.string() });

export const gameSchema = z.object({
  title: z.string(),
  tagline: z.string().optional(),
  summary: z.string().optional(),
  releaseDate: z.string().optional(),
  developer: z.string().optional(),
  publisher: z.string().optional(),
  engine: z.string().optional(),
  genres: z.array(z.string()).default([]),
  platforms: z.array(z.string()).default([]),
  media: z.object({
    hero: z.string().url().optional(),
    logo: z.string().url().optional(),
    screenshots: z.array(z.string().url()).default([]),
    trailer: z.object({ title: z.string(), url: z.string().url(), streamUrl: z.string().url().optional() }).optional(),
  }),
  multiplayer: z.object({
    campaignCoop: z.boolean().optional(),
    onlineCoop: z.boolean().optional(),
    localCoop: z.boolean().optional(),
    onlinePvp: z.boolean().optional(),
    localPvp: z.boolean().optional(),
    sharedScreen: z.boolean().optional(),
    splitScreen: z.boolean().optional(),
    maxPlayers: z.number().int().positive().optional(),
    crossplay: z.boolean().optional(),
    crossplayPlatforms: z.array(z.string()).default([]),
  }).optional(),
  ratings: z.array(ratingSchema).default([]),
  prices: z.array(priceSchema).default([]),
  systemRequirements: z.object({ minimum: z.array(requirementSchema).default([]), recommended: z.array(requirementSchema).default([]) }).optional(),
  retrievedAt: z.string().datetime(),
  sources: z.array(z.string().url()),
});

export const gameOutputSchema = { game: gameSchema };
export type Game = z.infer<typeof gameSchema>;
