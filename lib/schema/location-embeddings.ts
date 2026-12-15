import { z } from 'zod'

export const locationEmbeddingsQuerySchema = z.object({
  query: z
    .string()
    .optional()
    .describe(
      'Natural-language description of satellite/aerial imagery features (e.g. "heavy machinery used to fell timber", "construction sites", "recently cleared forest areas")'
    ),
  location: z
    .string()
    .optional()
    .describe(
      'Location name, state, or region to search (e.g. "Oregon", "Phoenix, Arizona", "Sacramento, California"). A complete latitude/longitude pair takes precedence and defines the search area.'
    ),
  latitude: z
    .number()
    .min(-90)
    .max(90)
    .optional()
    .describe('Optional explicit latitude coordinate (-90 to 90). When supplied with longitude, the coordinate pair defines the search area and takes precedence over location.'),
  longitude: z
    .number()
    .min(-180)
    .max(180)
    .optional()
    .describe('Optional explicit longitude coordinate (-180 to 180). When supplied with latitude, the coordinate pair defines the search area and takes precedence over location.'),
  top_k: z
    .number()
    .int()
    .positive()
    .optional()
    .default(3)
    .describe('Number of top embedding search results to return (default: 3)'),
  tenantId: z
    .string()
    .optional()
    .describe('Optional tenant ID for the embeddings API'),
  collectionId: z
    .string()
    .regex(/^col_[A-Za-z0-9]+$/, 'Collection IDs must use the LGND col_ identifier format.')
    .optional()
    .describe('Optional collection ID for the embeddings API'),
  apiKey: z
    .string()
    .optional()
    .describe('Optional API key override for the embeddings API')
}).superRefine((value, ctx) => {
  if ((value.latitude === undefined) !== (value.longitude === undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['latitude'], message: 'Latitude and longitude must be supplied together.' })
  }
})

export type LocationEmbeddingsQuery = z.infer<typeof locationEmbeddingsQuerySchema>
