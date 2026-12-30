import { z } from 'zod'

export const legendGeoSearchSchema = z.object({
  query: z.string().min(1).describe('Natural-language description of the satellite imagery to find.'),
  latitude: z.number().min(-90).max(90).optional().describe('Optional area center latitude.'),
  longitude: z.number().min(-180).max(180).optional().describe('Optional area center longitude.'),
  location: z.string().optional().describe('Optional place name to resolve to an area center.'),
  radius_km: z.number().positive().max(500).optional().default(50).describe('Search radius in kilometers when using a center point.')
})
