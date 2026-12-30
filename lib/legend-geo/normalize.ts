export interface LegendGeoChip {
  chip_id: string
  collection: string
  datetime: string
  score: string | number
  centroid: { type: string; coordinates: [number, number] } | null
  thumbnail_url: string
}

function record(value: unknown): Record<string, any> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, any>
    : null
}

function asText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export function parseLegendGeoResult(structuredContent: unknown, contentText: string, limit = 3) {
  let source: unknown = structuredContent
  if (!source && contentText) {
    try { source = JSON.parse(contentText) } catch { source = undefined }
  }

  const object = record(source)
  const rows = Array.isArray(source)
    ? source
    : object
      ? [object.results, object.items, object.data, object.chips, object.features].find(Array.isArray) || []
      : []

  const results = (rows as unknown[])
    .map((raw, index) => {
      const item = record(raw)
      if (!item) return null
      const point = record(item.centroid) || record(item.geometry) || record(item.location)
      const coords = Array.isArray(point?.coordinates) ? point.coordinates : null
      const lon = coords?.[0]
      const lat = coords?.[1]
      const centroid = typeof lon === 'number' && Number.isFinite(lon) && lon >= -180 && lon <= 180 &&
        typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90
        ? { type: 'Point', coordinates: [lon, lat] as [number, number] }
        : null
      const chipId = asText(item.chip_id) || asText(item.chipId) || asText(item.id) || `Result ${index + 1}`
      const thumbnail = asText(item.thumbnail_url) || asText(item.thumbnailUrl) || asText(item.preview_url) || asText(item.previewUrl) || asText(item.image_url)
      const score = typeof item.score === 'number' && Number.isFinite(item.score)
        ? item.score
        : asText(item.score) || 'N/A'
      const normalized: LegendGeoChip = {
        chip_id: chipId,
        collection: asText(item.collection) || asText(item.index) || 'N/A',
        datetime: asText(item.datetime) || asText(item.acquired_at) || asText(item.date) || 'N/A',
        score,
        centroid,
        thumbnail_url: thumbnail || ''
      }
      return normalized
    })
    .filter((item): item is LegendGeoChip => item !== null)
    .slice(0, Math.min(Math.max(limit, 1), 3))

  const images: string[] = []
  const indexedChips: LegendGeoChip[] = []
  for (const item of results) {
    if (!item.thumbnail_url) continue
    images.push(item.thumbnail_url)
    indexedChips.push(item)
  }

  const formattedResult = results.length
    ? results.map((item, index) => {
      const coordinates = item.centroid
        ? `[${item.centroid.coordinates[1]}, ${item.centroid.coordinates[0]}]`
        : 'N/A'
      const score = typeof item.score === 'number' ? item.score.toFixed(4) : item.score
      return `${index + 1}. Chip ID: ${item.chip_id} | Collection: ${item.collection} | Date: ${item.datetime} | Score: ${score} | Centroid: ${coordinates}${item.thumbnail_url ? ` | Image: ${item.thumbnail_url}` : ''}`
    }).join('\n')
    : contentText || 'No Legend Geo results found.'

  return { results, images, indexedChips, formattedResult }
}
