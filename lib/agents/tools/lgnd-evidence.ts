import { z } from 'zod'
import type { LgndHttpError } from './lgnd-client'
import type { ToolStatusResult } from '@/lib/types/tool-status'

const evidenceItemSchema = z.record(z.unknown())
const evidenceItemsSchema = z.array(evidenceItemSchema)

export function extractLgndItems(response: unknown): Record<string, any>[] {
  const envelope = z.object({ results: z.unknown().optional(), items: z.unknown().optional(), data: z.unknown().optional(), chips: z.unknown().optional() }).passthrough()
  const candidates: unknown[] = Array.isArray(response) ? [response] : (() => {
    const parsed = envelope.safeParse(response)
    if (!parsed.success) return []
    return [parsed.data.results, parsed.data.items, parsed.data.data, parsed.data.chips]
  })()
  for (const candidate of candidates) {
    const parsed = evidenceItemsSchema.safeParse(candidate)
    if (parsed.success) return parsed.data as Record<string, any>[]
  }
  return []
}

export function classifyLgndError(error: LgndHttpError, collectionId: string): ToolStatusResult {
  const body = error.body.toLowerCase()
  if (error.status === 422 && (body.includes('intersect collection bounds') || body.includes('validation_error'))) {
    return {
      status: 'error', code: 'COLLECTION_BOUNDS',
      message: `The requested location is outside the selected LGND collection bounds (${collectionId}). Choose a collection covering this area or update LGND_COLLECTION_ID.`
    }
  }
  if (error.status === 422) return { status: 'error', code: 'VALIDATION_ERROR', message: 'The embeddings request failed validation.' }
  return { status: 'error', code: 'PROVIDER_ERROR', message: `Embeddings API returned HTTP ${error.status}${error.body ? `: ${error.body}` : ''}` }
}

export function formatLgndEvidence(items: any[]) {
  const topItems = items.slice(0, 3)
  const indexedChips = topItems.flatMap(item => {
    const chipId = item?.chip_id || item?.chipId || item?.id
    const thumbnailUrl = item?.thumbnail_url
    if (!chipId || !thumbnailUrl) return []
    const date = typeof item.datetime === 'string' ? item.datetime.split('T')[0] : 'N/A'
    const score = typeof item.score === 'number' ? item.score.toFixed(4) : item.score || 'N/A'
    return [{ chip_id: String(chipId), collection: item.collection ? String(item.collection) : 'N/A', datetime: date, score, centroid: item.centroid || null, thumbnail_url: thumbnailUrl }]
  })
  const formattedResult = topItems.length ? topItems.map((item, index) => {
    const chipId = item.chip_id || item.chipId || item.id || `Chip #${index + 1}`
    const date = typeof item.datetime === 'string' ? item.datetime.split('T')[0] : 'N/A'
    const score = typeof item.score === 'number' ? item.score.toFixed(4) : item.score || 'N/A'
    const coordinates = item.centroid?.coordinates
    const centroid = Array.isArray(coordinates) ? `[${coordinates[1]}, ${coordinates[0]}]` : 'N/A'
    return `${index + 1}. Chip ID: ${chipId} | Collection: ${item.collection || 'N/A'} | Date: ${date} | Score: ${score} | Centroid: ${centroid}${item.thumbnail_url ? ` | Image: ${item.thumbnail_url}` : ''}`
  }).join('\n') : 'No matches found.'
  return { items: topItems, indexedChips, images: indexedChips.map(chip => chip.thumbnail_url), formattedResult }
}
