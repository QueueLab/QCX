import { createStreamableValue } from 'ai/rsc'
import { locationEmbeddingsQuerySchema } from '@/lib/schema/location-embeddings'
import { ToolProps } from '.'
import { LocationEmbeddingsSection } from '@/components/location-embeddings-section'
import { createDeadlineSignal } from '@/lib/utils/with-timeout'
import { bboxPolygon, centroid } from '@turf/turf'
import { isFiniteCoordinate, isValidLatitude, isValidLongitude } from '@/lib/geo/coordinates'
import { requestLgnd } from './lgnd-client'
import { classifyLgndError, extractLgndItems, formatLgndEvidence } from './lgnd-evidence'
import type { ToolStatus } from '@/lib/types/tool-status'

const DEFAULT_TENANT_ID = 'ten_01a0cd9a20c671b59c2cf55ee847bc66'

export interface IndexedChip {
  chip_id: string
  collection: string
  datetime: string
  score: string | number
  centroid: any
  thumbnail_url: string
}

export interface LocationEmbeddingsSuccessPayload {
  query?: string
  location?: string
  latitude?: number
  longitude?: number
  top_k: number
  tenantId: string
  collectionId: string
  results: any
  images: string[]
  indexedChips: IndexedChip[]
  formattedResult: string
  error?: undefined
  status: ToolStatus
  code?: string
}

export interface LocationEmbeddingsErrorPayload {
  query?: string
  location?: string
  latitude?: number
  longitude?: number
  top_k?: number
  error: string
  images?: undefined
  indexedChips?: undefined
  formattedResult?: undefined
  status: ToolStatus
  code?: string
}

export type LocationEmbeddingsResult =
  | LocationEmbeddingsSuccessPayload
  | LocationEmbeddingsErrorPayload

/** Uses the most recent user-drawn polygon as the LGND area of interest. */
export function getDrawnAreaOfInterest(drawnFeatures: ToolProps['drawnFeatures'] = []) {
  const polygon = [...(Array.isArray(drawnFeatures) ? drawnFeatures : [])]
    .reverse()
    .find(
      feature =>
        feature?.type === 'Polygon' &&
        feature.geometry?.type === 'Polygon' &&
        Array.isArray(feature.geometry.coordinates?.[0]) &&
        feature.geometry.coordinates[0].length >= 4 &&
        feature.geometry.coordinates[0].every(
          (point: unknown) =>
            Array.isArray(point) && isValidLongitude(point[0]) && isValidLatitude(point[1])
        )
    )
  if (!polygon) return null
  const area = polygon.geometry as any
  const center = centroid(area).geometry.coordinates
  const longitude = center[0]
  const latitude = center[1]
  return {
    geometry: { type: 'Polygon', coordinates: polygon.geometry.coordinates },
    latitude,
    longitude
  }
}

export const locationEmbeddingsTool = ({ uiStream, fullResponse, drawnFeatures }: ToolProps) => ({
  description:
    'Search geospatial satellite/aerial vector embeddings using natural language text queries or coordinates, geocodes place names via Mapbox, and retrieves satellite thumbnail preview URLs. A complete caller-supplied latitude/longitude pair defines the search area and takes precedence over location.',
  parameters: locationEmbeddingsQuerySchema,
  execute: async ({
    query,
    location,
    latitude,
    longitude,
    top_k = 3,
    tenantId,
    collectionId,
    apiKey
  }: {
    query?: string
    location?: string
    latitude?: number
    longitude?: number
    top_k?: number
    tenantId?: string
    collectionId?: string
    apiKey?: string
  }) => {
    const streamResults = createStreamableValue<string>()
    uiStream.append(<LocationEmbeddingsSection result={streamResults.value} />)

    const hasExplicitCoordinates = latitude !== undefined && longitude !== undefined
    let resolvedLatitude = latitude
    let resolvedLongitude = longitude
    let resolvedGeometry: any = null

    const drawnArea =
      !location && (latitude === undefined || longitude === undefined)
        ? getDrawnAreaOfInterest(drawnFeatures)
        : null
    if (drawnArea) {
      resolvedGeometry = drawnArea.geometry
      resolvedLatitude = drawnArea.latitude
      resolvedLongitude = drawnArea.longitude
    }

    // If a place location is provided, geocode via Mapbox to extract coordinates/geometry
    if (location && !hasExplicitCoordinates) {
      const mapboxToken =
        process.env.MAPBOX_ACCESS_TOKEN ||
        process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN ||
        ''

      if (mapboxToken) {
        try {
          const mapboxUrl = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(
            location
          )}.json?access_token=${mapboxToken}&limit=1`
          const mapboxRes = await fetch(mapboxUrl, {
            method: 'GET',
            signal: createDeadlineSignal(10_000)
          })

          if (mapboxRes.ok) {
            const mapboxData = await mapboxRes.json()
            const feature = mapboxData?.features?.[0]
            if (feature) {
              const featureCenter =
                Array.isArray(feature.center) && feature.center.length >= 2
                  ? feature.center
                  : feature.geometry?.type === 'Point' && Array.isArray(feature.geometry.coordinates)
                    ? feature.geometry.coordinates
                    : null
              if (
                featureCenter &&
                isFiniteCoordinate(featureCenter[0]) &&
                isFiniteCoordinate(featureCenter[1])
              ) {
                resolvedLongitude = featureCenter[0]
                resolvedLatitude = featureCenter[1]
              }

              if (feature.geometry && feature.geometry.type !== 'Point') {
                resolvedGeometry = feature.geometry
              } else if (Array.isArray(feature.bbox) && feature.bbox.length === 4) {
                const [minX, minY, maxX, maxY] = feature.bbox
                resolvedGeometry = bboxPolygon([minX, minY, maxX, maxY]).geometry
              } else if (resolvedLatitude !== undefined && resolvedLongitude !== undefined) {
                // Point-only Mapbox features have no boundary. Use a ~22 km square
                // around the center so a requested location is still applied.
                const latitudeDelta = 0.1
                const longitudeDelta = Math.min(
                  180,
                  latitudeDelta / Math.max(Math.cos((resolvedLatitude * Math.PI) / 180), 0.01)
                )
                const minX = Math.max(-180, resolvedLongitude - longitudeDelta)
                const maxX = Math.min(180, resolvedLongitude + longitudeDelta)
                const minY = Math.max(-90, resolvedLatitude - latitudeDelta)
                const maxY = Math.min(90, resolvedLatitude + latitudeDelta)
                resolvedGeometry = bboxPolygon([minX, minY, maxX, maxY]).geometry
              }
            }
          }
        } catch (mapboxErr) {
          console.error('Mapbox geocoding error in locationEmbeddingsTool:', mapboxErr)
        }
      }
    }

    if (hasExplicitCoordinates && query?.trim()) {
      // A complete caller-supplied coordinate pair is authoritative, even when a location label is also present.
      const latitudeDelta = 0.1
      const longitudeDelta = Math.min(
        180,
        latitudeDelta / Math.max(Math.cos((resolvedLatitude! * Math.PI) / 180), 0.01)
      )
      const minX = Math.max(-180, resolvedLongitude! - longitudeDelta)
      const maxX = Math.min(180, resolvedLongitude! + longitudeDelta)
      const minY = Math.max(-90, resolvedLatitude! - latitudeDelta)
      const maxY = Math.min(90, resolvedLatitude! + latitudeDelta)
      resolvedGeometry = bboxPolygon([minX, minY, maxX, maxY]).geometry
    }

    const effectiveTenantId =
      tenantId || process.env.LGND_TENANT_ID || DEFAULT_TENANT_ID
    const effectiveCollectionId =
      collectionId !== undefined ? collectionId.trim() : (process.env.LGND_COLLECTION_ID || '').trim()
    const effectiveApiKey =
      apiKey ||
      process.env.LGND_EMBEDDINGS_API_KEY ||
      process.env.EMBEDDINGS_API_KEY ||
      process.env.LGND_API_KEY ||
      ''

    // Determine endpoint: use search-by-text if natural language query is provided, else search-by-location
    const isTextSearch = Boolean(query && query.trim().length > 0)
    const hasTextSearchLocation =
      Boolean(location?.trim()) || latitude !== undefined || longitude !== undefined

    if (isTextSearch && hasTextSearchLocation && !resolvedGeometry) {
      const errorPayload = {
        query,
        location,
        latitude: resolvedLatitude,
        longitude: resolvedLongitude,
        top_k,
        status: 'error' as const,
        code: 'INVALID_REQUEST',
        error:
          'Text search with a location requires a polygon boundary. Provide a place that can be resolved to a boundary or draw an area; for point-based similarity, omit the text query.'
      }
      streamResults.done(JSON.stringify(errorPayload))
      return errorPayload
    }

    if (
      !isTextSearch &&
      (resolvedLatitude === undefined || resolvedLongitude === undefined)
    ) {
      const errorPayload = {
        status: 'error' as const, code: 'INVALID_COORDINATES',
        error: 'Location search requires valid latitude and longitude coordinates.'
      }
      streamResults.done(JSON.stringify(errorPayload))
      return errorPayload
    }

    if (!effectiveCollectionId || !/^col_[A-Za-z0-9]+$/.test(effectiveCollectionId)) {
      const errorPayload = { query, location, latitude: resolvedLatitude, longitude: resolvedLongitude, top_k, status: 'unconfigured' as const, code: effectiveCollectionId ? 'UNKNOWN_COLLECTION' : 'MISSING_COLLECTION', message: effectiveCollectionId ? 'The configured LGND collection identifier is invalid.' : 'Location embeddings are not configured. Set LGND_COLLECTION_ID.', error: effectiveCollectionId ? 'The configured LGND collection identifier is invalid.' : 'Location embeddings are not configured. Set LGND_COLLECTION_ID.' }
      streamResults.done(JSON.stringify(errorPayload))
      return errorPayload
    }

    if (!effectiveApiKey) {
      const errorPayload = {
        query,
        location,
        latitude: resolvedLatitude,
        longitude: resolvedLongitude,
        top_k,
        status: 'unconfigured' as const,
        code: 'MISSING_API_KEY',
        message: 'Location embeddings are not configured. Set LGND_EMBEDDINGS_API_KEY in the server environment.',
        error: 'Location embeddings are not configured. Set LGND_EMBEDDINGS_API_KEY in the server environment.'
      }
      streamResults.done(JSON.stringify(errorPayload))
      return errorPayload
    }

    const searchEndpoint = isTextSearch
      ? `https://embeddings.api.lgnd.ai/v1/tenants/${effectiveTenantId}/collections/${effectiveCollectionId}/search-by-text`
      : `https://embeddings.api.lgnd.ai/v1/tenants/${effectiveTenantId}/collections/${effectiveCollectionId}/search-by-location`

    const requestBody: Record<string, any> = { top_k }

    if (isTextSearch) {
      requestBody.query = query
      if (resolvedGeometry) requestBody.geometry = resolvedGeometry
    } else {
      requestBody.latitude = resolvedLatitude
      requestBody.longitude = resolvedLongitude
    }

    const response = await requestLgnd({
      endpoint: searchEndpoint,
      apiKey: effectiveApiKey,
      body: requestBody,
      signal: createDeadlineSignal(15_000)
    })
    if (!response.ok) {
      const classified = classifyLgndError(response.error, effectiveCollectionId)
      const errorPayload = {
        query, location, latitude: resolvedLatitude, longitude: resolvedLongitude, top_k,
        status: classified.status, code: classified.code, message: classified.message, error: classified.message
      }
      streamResults.done(JSON.stringify(errorPayload))
      return errorPayload
    }
    const apiResponse: any = response.data

    // Pure evidence parser keeps response interpretation independent from provider transport.
    const itemsList = extractLgndItems(apiResponse)

    // Limit processing list to top 3
    const topItemsList = itemsList.slice(0, 3)

    // Fetch thumbnail URLs and build indexed metadata for each chip
    const thumbnailImages: string[] = []
    const indexedChips: Array<{
      chip_id: string
      collection: string
      datetime: string
      score: string | number
      centroid: any
      thumbnail_url: string
    }> = []

    if (topItemsList.length > 0) {
      const thumbnailPromises = topItemsList.map(async item => {
        const chipId = item.chip_id || item.chipId || item.id
        if (!chipId) return null

        let imgUrl = item.thumbnail_url
        if (!imgUrl) {
          try {
            const thumbUrl = `https://embeddings.api.lgnd.ai/v1/chips/${chipId}/thumbnail/url`
            const thumbResponse = await requestLgnd<Record<string, any>>({
              endpoint: thumbUrl,
              apiKey: effectiveApiKey,
              method: 'GET',
              signal: createDeadlineSignal(10_000)
            })
            if (thumbResponse.ok) {
              const thumbData = thumbResponse.data
              imgUrl = thumbData.url || thumbData.thumbnailUrl || thumbData.thumbnail_url || thumbData.signed_url
            }
          } catch (thumbErr) {
            console.warn(`Failed to fetch thumbnail URL for chip_id ${chipId}.`)
          }
        }

        if (imgUrl) {
          item.thumbnail_url = imgUrl
          const dt = typeof item.datetime === 'string' ? item.datetime.split('T')[0] : 'N/A'
          const score = typeof item.score === 'number' ? item.score.toFixed(4) : item.score || 'N/A'
          return {
            chip_id: String(chipId),
            collection: item.collection ? String(item.collection) : 'N/A',
            datetime: dt,
            score,
            centroid: item.centroid || null,
            thumbnail_url: imgUrl
          }
        }
        return null
      })

      const fetchedResults = await Promise.allSettled(thumbnailPromises)
      fetchedResults.forEach(res => {
        if (res.status === 'fulfilled' && res.value) {
          thumbnailImages.push(res.value.thumbnail_url)
          indexedChips.push(res.value)
        }
      })
    }

    const evidence = formatLgndEvidence(topItemsList)
    const formattedSummary = evidence.formattedResult
    const safeIndexedChips = indexedChips

    const payload = {
      query,
      location,
      latitude: resolvedLatitude,
      longitude: resolvedLongitude,
      top_k,
      tenantId: effectiveTenantId,
      collectionId: effectiveCollectionId,
      results: apiResponse,
      images: thumbnailImages,
      indexedChips: safeIndexedChips,
      formattedResult: formattedSummary,
      status: 'success' as const
    }

    streamResults.done(JSON.stringify(payload))
    return payload
  }
})
