import { createStreamableValue } from 'ai/rsc'
import { locationEmbeddingsQuerySchema } from '@/lib/schema/location-embeddings'
import { ToolProps } from '.'
import { LocationEmbeddingsSection } from '@/components/location-embeddings-section'
import { createDeadlineSignal } from '@/lib/utils/with-timeout'

const DEFAULT_TENANT_ID = 'ten_01a0cd9a20c671b59c2cf55ee847bc66'
const DEFAULT_COLLECTION_ID = 'col_01a0cd9a20e170daac4573a3f7200000'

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
}

export type LocationEmbeddingsResult =
  | LocationEmbeddingsSuccessPayload
  | LocationEmbeddingsErrorPayload

const isFiniteCoordinate = (value: unknown) => typeof value === 'number' && Number.isFinite(value)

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
            Array.isArray(point) && isFiniteCoordinate(point[0]) && isFiniteCoordinate(point[1])
        )
    )
  if (!polygon) return null
  const ring: number[][] = polygon.geometry.coordinates[0]
  const unique = ring.slice(0, -1)
  const longitude = unique.reduce((sum, p) => sum + p[0], 0) / unique.length
  const latitude = unique.reduce((sum, p) => sum + p[1], 0) / unique.length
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
                resolvedGeometry = {
                  type: 'Polygon',
                  coordinates: [
                    [
                      [minX, minY],
                      [maxX, minY],
                      [maxX, maxY],
                      [minX, maxY],
                      [minX, minY]
                    ]
                  ]
                }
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
                resolvedGeometry = {
                  type: 'Polygon',
                  coordinates: [[
                    [minX, minY],
                    [maxX, minY],
                    [maxX, maxY],
                    [minX, maxY],
                    [minX, minY]
                  ]]
                }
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
      resolvedGeometry = {
        type: 'Polygon',
        coordinates: [[[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY], [minX, minY]]]
      }
    }

    const effectiveTenantId =
      tenantId || process.env.LGND_TENANT_ID || DEFAULT_TENANT_ID
    const effectiveCollectionId =
      collectionId || process.env.LGND_COLLECTION_ID || DEFAULT_COLLECTION_ID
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
        error: 'Location search requires valid latitude and longitude coordinates.'
      }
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
        error: 'Location embeddings are not configured. Set LGND_EMBEDDINGS_API_KEY in the server environment.'
      }
      streamResults.done(JSON.stringify(errorPayload))
      return errorPayload
    }

    const searchEndpoint = isTextSearch
      ? `https://embeddings.api.lgnd.ai/v1/tenants/${effectiveTenantId}/collections/${effectiveCollectionId}/search-by-text`
      : `https://embeddings.api.lgnd.ai/v1/tenants/${effectiveTenantId}/collections/${effectiveCollectionId}/search-by-location`

    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    }

    if (effectiveApiKey) {
      headers['Authorization'] = effectiveApiKey.startsWith('Bearer ')
        ? effectiveApiKey
        : `Bearer ${effectiveApiKey}`
    }

    const requestBody: Record<string, any> = { top_k }

    if (isTextSearch) {
      requestBody.query = query
      if (resolvedGeometry) {
        requestBody.geometry = resolvedGeometry
      }
    } else {
      requestBody.latitude = resolvedLatitude
      requestBody.longitude = resolvedLongitude
    }

    let apiResponse: any = null
    let errorMsg: string | null = null

    try {
      const res = await fetch(searchEndpoint, {
        method: 'POST',
        headers,
        signal: createDeadlineSignal(15_000),
        body: JSON.stringify(requestBody)
      })

      if (!res.ok) {
        const errorText = await res.text().catch(() => '')

        const isGeometryBoundsError =
          res.status === 422 ||
          errorText.includes('intersect collection bounds') ||
          errorText.includes('VALIDATION_ERROR')

        if (isGeometryBoundsError) {
          errorMsg = `The requested location is outside the selected LGND collection bounds (${effectiveCollectionId}). Choose a collection covering this area or update LGND_COLLECTION_ID.`
        } else {
          errorMsg = `Embeddings API returned HTTP ${res.status}: ${errorText || res.statusText}`
        }
      } else {
        apiResponse = await res.json()
      }
    } catch (err: any) {
      console.error('Location Embeddings API error:', err)
      errorMsg = `Location Embeddings API error: ${err.message || String(err)}`
    }

    if (errorMsg) {
      const errorPayload = {
        query,
        location,
        latitude: resolvedLatitude,
        longitude: resolvedLongitude,
        top_k,
        error: errorMsg
      }
      streamResults.done(JSON.stringify(errorPayload))
      return errorPayload
    }

    // Extract items list
    let itemsList: any[] = []
    if (Array.isArray(apiResponse)) {
      itemsList = apiResponse
    } else if (apiResponse && typeof apiResponse === 'object') {
      if (Array.isArray(apiResponse.results)) {
        itemsList = apiResponse.results
      } else if (Array.isArray(apiResponse.items)) {
        itemsList = apiResponse.items
      } else if (Array.isArray(apiResponse.data)) {
        itemsList = apiResponse.data
      } else if (Array.isArray(apiResponse.chips)) {
        itemsList = apiResponse.chips
      }
    }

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
            const thumbHeaders: Record<string, string> = {}
            if (effectiveApiKey) {
              thumbHeaders['Authorization'] = effectiveApiKey.startsWith('Bearer ')
                ? effectiveApiKey
                : `Bearer ${effectiveApiKey}`
            }

            const thumbRes = await fetch(thumbUrl, {
              method: 'GET',
              headers: thumbHeaders,
              signal: createDeadlineSignal(10_000)
            })

            if (thumbRes.ok) {
              const thumbData = await thumbRes.json()
              imgUrl =
                thumbData.url ||
                thumbData.thumbnailUrl ||
                thumbData.thumbnail_url ||
                thumbData.signed_url
            }
          } catch (thumbErr) {
            console.error(`Failed to fetch thumbnail URL for chip_id ${chipId}:`, thumbErr)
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

    const formattedSummary = topItemsList.length > 0
      ? topItemsList.map((item, idx) => {
          const chipId = item.chip_id || item.chipId || item.id || `Chip #${idx + 1}`
          const collection = item.collection || 'N/A'
          const dt = item.datetime ? item.datetime.split('T')[0] : 'N/A'
          const score = typeof item.score === 'number' ? item.score.toFixed(4) : item.score || 'N/A'
          const coords = item.centroid?.coordinates
            ? `[${item.centroid.coordinates[1]}, ${item.centroid.coordinates[0]}]`
            : 'N/A'
          const thumb = item.thumbnail_url ? ` | Image: ${item.thumbnail_url}` : ''
          return `${idx + 1}. Chip ID: ${chipId} | Collection: ${collection} | Date: ${dt} | Score: ${score} | Centroid: ${coords}${thumb}`
        }).join('\n')
      : 'No matches found.'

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
      indexedChips,
      formattedResult: formattedSummary
    }

    streamResults.done(JSON.stringify(payload))
    return payload
  }
})
