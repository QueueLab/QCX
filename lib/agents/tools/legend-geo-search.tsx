import { createStreamableValue } from 'ai/rsc'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { LocationEmbeddingsSection } from '@/components/location-embeddings-section'
import { getClerkUserIdOnServer, getCurrentUserIdOnServer } from '@/lib/auth/get-current-user'
import { LegendGeoOAuthProvider, MCP_URL } from '@/lib/legend-geo/provider'
import { parseLegendGeoResult } from '@/lib/legend-geo/normalize'
import { legendGeoSearchSchema } from '@/lib/schema/legend-geo'
import { createDeadlineSignal } from '@/lib/utils/with-timeout'
import { headers } from 'next/headers'
import type { ToolProps } from '.'
import type { z } from 'zod'
import type { FetchLike } from '@modelcontextprotocol/sdk/shared/transport.js'

const createDeadlineFetch = (deadlineSignal: AbortSignal): FetchLike => async (input, init) => {
  const controller = new AbortController()
  const signals = [init?.signal, deadlineSignal].filter((signal): signal is AbortSignal => Boolean(signal))
  const abort = () => controller.abort()
  for (const signal of signals) {
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
  }
  try {
    return await fetch(input, { ...init, signal: controller.signal })
  } finally {
    for (const signal of signals) signal.removeEventListener('abort', abort)
  }
}

const getCallbackUrl = async () => {
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')
  if (configuredUrl) return `${configuredUrl}/api/legend-geo/callback`
  const requestHeaders = await headers()
  const host = requestHeaders.get('x-forwarded-host') || requestHeaders.get('host') || 'localhost:3000'
  const proto = requestHeaders.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}/api/legend-geo/callback`
}

export const legendGeoSearchTool = ({ uiStream, drawnFeatures }: Pick<ToolProps, 'uiStream' | 'drawnFeatures'>) => ({
  description: 'Search satellite and aerial imagery through the authenticated Legend Geo MCP server. This is the QCX location-embeddings backend and supports natural-language search with an optional center and radius.',
  parameters: legendGeoSearchSchema,
  execute: async (params: z.infer<typeof legendGeoSearchSchema>) => {
    const stream = createStreamableValue<string>()
    uiStream.append(<LocationEmbeddingsSection result={stream.value} toolName="legendGeoSearch" />)
    const { query, location, latitude, longitude, radius_km = 50 } = params
    const top_k = 3

    const finishError = (error: string) => {
      const payload = { query, location, latitude, longitude, top_k, provider: 'Legend Geo', tenantId: 'Legend Geo', error }
      stream.done(JSON.stringify(payload))
      return payload
    }

    const [userId, clerkUserId] = await Promise.all([
      getCurrentUserIdOnServer(),
      getClerkUserIdOnServer()
    ])
    if (!userId || !clerkUserId) return finishError('Please sign in to QCX and connect your Legend Geo account in Settings → Plugins.')
    if (!process.env.LGND_GEO_INDEX) return finishError('Legend Geo is not configured for this deployment (missing LGND_GEO_INDEX).')
    if (drawnFeatures?.some(feature => feature.type === 'Polygon') && latitude === undefined && longitude === undefined && !location) {
      return finishError('Legend Geo search currently requires a text query and an optional center/radius. Polygon searches are not enabled until the provider contract is verified.')
    }

    let centerLat = latitude
    let centerLon = longitude
    if (location && (centerLat === undefined || centerLon === undefined)) {
      const mapboxToken = process.env.MAPBOX_ACCESS_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN
      if (!mapboxToken) return finishError('Place-name search requires Mapbox configuration or explicit coordinates.')
      try {
        const response = await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(location)}.json?access_token=${mapboxToken}&limit=1`, {
          signal: createDeadlineSignal(8_000)
        })
        if (!response.ok) return finishError('Could not resolve the requested place name.')
        const feature = (await response.json())?.features?.[0]
        if (!Array.isArray(feature?.center) || feature.center.length < 2) return finishError('Could not resolve the requested place name.')
        centerLon ??= feature.center[0]
        centerLat ??= feature.center[1]
      } catch {
        return finishError('Place-name lookup failed. Try explicit coordinates.')
      }
    }

    if ((centerLat === undefined) !== (centerLon === undefined)) return finishError('Provide both latitude and longitude, or neither.')

    const provider = new LegendGeoOAuthProvider(userId, clerkUserId, await getCallbackUrl())
    if (!await provider.initialize() || !(await provider.tokens())?.access_token) {
      return finishError('Connect your Legend Geo account in Settings → Plugins before searching.')
    }
    const client = new Client({ name: 'QCX Legend Geo Plugin', version: '1.0.0' })
    const deadlineController = new AbortController()
    const deadlineTimer = setTimeout(() => {
      deadlineController.abort()
      void client.close().catch(() => undefined)
    }, 30_000)
    const transport = new StreamableHTTPClientTransport(new URL(MCP_URL), {
      authProvider: provider,
      fetch: createDeadlineFetch(deadlineController.signal)
    })

    try {
      await client.connect(transport)
      const area = centerLat !== undefined && centerLon !== undefined
        ? { lat: centerLat, lon: centerLon, radius_km }
        : undefined
      const args: Record<string, unknown> = { index: process.env.LGND_GEO_INDEX, text: query }
      if (area) args.area = area
      const result = await client.callTool({ name: 'search_place_find', arguments: args }, undefined, { signal: deadlineController.signal })
      if (result.isError) return finishError('Legend Geo returned an error for this search.')

      const content: any[] = Array.isArray(result.content) ? result.content : []
      const text = content
        .filter((item: any) => item?.type === 'text' && typeof item.text === 'string')
        .map((item: any) => item.text as string)
        .join('\n')
      const normalized = parseLegendGeoResult(result.structuredContent, text, top_k)
      const firstCentroid = normalized.results[0]?.centroid?.coordinates
      const resultLatitude = centerLat ?? (firstCentroid ? firstCentroid[1] : undefined)
      const resultLongitude = centerLon ?? (firstCentroid ? firstCentroid[0] : undefined)
      const payload = {
        query,
        location,
        timestamp: new Date().toISOString(),
        latitude: resultLatitude,
        longitude: resultLongitude,
        top_k,
        tenantId: 'Legend Geo',
        collectionId: process.env.LGND_GEO_INDEX,
        results: normalized.results,
        images: normalized.images,
        indexedChips: normalized.indexedChips,
        formattedResult: normalized.formattedResult
      }
      stream.done(JSON.stringify(payload))
      return payload
    } catch (error) {
      console.error('[LegendGeoSearch] MCP search failed:', error)
      return finishError('Legend Geo search failed. Check that your account is connected and try again.')
    } finally {
      clearTimeout(deadlineTimer)
      await client.close().catch(() => undefined)
    }
  }
})
