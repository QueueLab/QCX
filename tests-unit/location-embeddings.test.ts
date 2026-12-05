import { afterAll, beforeAll, describe, expect, it, mock } from 'bun:test'

mock.module('@/components/location-embeddings-section', () => ({ LocationEmbeddingsSection: () => null }))
const originalCollectionId = process.env.LGND_COLLECTION_ID
beforeAll(() => { process.env.LGND_COLLECTION_ID = 'col_test' })
afterAll(() => {
  if (originalCollectionId === undefined) delete process.env.LGND_COLLECTION_ID
  else process.env.LGND_COLLECTION_ID = originalCollectionId
})

mock.module('ai/rsc', () => ({
  createStreamableValue: (val: any) => ({
    value: val,
    update: () => {},
    done: () => {}
  }),
  useStreamableValue: (val: any) => [val, null, false],
  createStreamableUI: () => ({
    append: () => {},
    update: () => {}
  })
}))

const { locationEmbeddingsQuerySchema } = await import(
  '../lib/schema/location-embeddings'
)
const { locationEmbeddingsTool } = await import(
  '../lib/agents/tools/location-embeddings'
)

describe('Location Embeddings Tool', () => {
  it('validates schema inputs correctly with natural language queries', () => {
    const validTextParams = locationEmbeddingsQuerySchema.parse({
      query:
        'heavy machinery used to fell timber near forests that have not previously been cleared',
      location: 'Oregon',
      top_k: 10
    })

    expect(validTextParams.query).toContain('heavy machinery')
    expect(validTextParams.location).toBe('Oregon')
    expect(validTextParams.top_k).toBe(10)

    const validCoordParams = locationEmbeddingsQuerySchema.parse({
      latitude: 34.0454501975,
      longitude: -118.259248828,
      top_k: 5
    })

    expect(validCoordParams.latitude).toBe(34.0454501975)
    expect(validCoordParams.longitude).toBe(-118.259248828)
    expect(validCoordParams.top_k).toBe(5)

    expect(() =>
      locationEmbeddingsQuerySchema.parse({ latitude: 100, longitude: 0 })
    ).toThrow()
  })

  it('executes text search query with Mapbox geocoding and search-by-text endpoint', async () => {
    const mockUiStream = {
      append: () => {},
      update: () => {}
    }

    const originalFetch = globalThis.fetch
    const fetchCalls: Array<{ url: string; options: any }> = []

    process.env.MAPBOX_ACCESS_TOKEN = 'pk.test_mapbox_token'

    globalThis.fetch = (async (url: string | URL | Request, options?: RequestInit) => {
      const urlStr = url.toString()
      fetchCalls.push({ url: urlStr, options })

      if (urlStr.includes('api.mapbox.com/geocoding')) {
        return new Response(
          JSON.stringify({
            features: [
              {
                center: [-120.5542, 43.8041],
                bbox: [-124.5662, 41.9918, -116.4635, 46.292]
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      } else if (urlStr.includes('/search-by-text')) {
        return new Response(
          JSON.stringify({
            results: [{ chip_id: 'chip_oregon_1', score: 0.92 }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      } else if (urlStr.includes('/chips/chip_oregon_1/thumbnail/url')) {
        return new Response(
          JSON.stringify({ url: 'https://cdn.embeddings.api.lgnd.ai/oregon_thumb.png' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      return new Response('Not found', { status: 404 })
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: mockUiStream as any,
        fullResponse: ''
      })

      const result = await tool.execute({
        query:
          'heavy machinery used to fell timber near forests that have not previously been cleared',
        location: 'Oregon',
        top_k: 10,
        apiKey: 'sk_test_api_key'
      })

      // Check mapbox geocoding call
      expect(fetchCalls[0].url).toContain('api.mapbox.com/geocoding/v5/mapbox.places/Oregon.json')

      // Check search-by-text call
      const searchCall = fetchCalls.find(c => c.url.includes('/search-by-text'))
      expect(searchCall).toBeDefined()
      expect(searchCall?.options?.headers?.Authorization).toBe('Bearer sk_test_api_key')

      const sentBody = JSON.parse(searchCall?.options.body)
      expect(sentBody.query).toContain('heavy machinery')
      expect(sentBody.geometry.type).toBe('Polygon')

      // Check thumbnail url fetch and images result
      if ('error' in result) {
        throw new Error(`Unexpected tool error: ${result.error}`)
      }
      expect(result.images).toEqual(['https://cdn.embeddings.api.lgnd.ai/oregon_thumb.png'])
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('synthesizes a polygon for Point-only Mapbox results and still runs text search', async () => {
    const originalFetch = globalThis.fetch
    const originalMapboxToken = process.env.MAPBOX_ACCESS_TOKEN
    process.env.MAPBOX_ACCESS_TOKEN = 'pk.test_mapbox_token'
    const fetchCalls: Array<{ url: string; options?: RequestInit }> = []

    globalThis.fetch = (async (url: string | URL | Request, options?: RequestInit) => {
      const urlStr = url.toString()
      fetchCalls.push({ url: urlStr, options })
      if (urlStr.includes('api.mapbox.com/geocoding')) {
        return new Response(JSON.stringify({
          features: [{ geometry: { type: 'Point', coordinates: [-112.074, 33.4484] } }]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (urlStr.includes('/search-by-text')) {
        return new Response(JSON.stringify({ results: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      }
      return new Response('Not found', { status: 404 })
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: { append: () => {}, update: () => {} } as any,
        fullResponse: ''
      })
      const result = await tool.execute({
        query: 'construction sites',
        location: 'Phoenix, Arizona',
        apiKey: 'sk_test_api_key'
      })

      const searchCall = fetchCalls.find(call => call.url.includes('/search-by-text'))
      expect(searchCall).toBeDefined()
      const body = JSON.parse(searchCall?.options?.body as string)
      expect(body.query).toBe('construction sites')
      expect(body.geometry.type).toBe('Polygon')
      const ring = body.geometry.coordinates[0]
      expect(ring).toHaveLength(5)
      expect(ring[0][0]).toBeLessThan(-112.074)
      expect(ring[1][0]).toBeGreaterThan(-112.074)
      expect(ring[0][1]).toBeCloseTo(33.3484, 4)
      expect(ring[2][1]).toBeCloseTo(33.5484, 4)
      expect(ring[0]).toEqual(ring[4])
      expect('error' in result).toBe(false)
    } finally {
      globalThis.fetch = originalFetch
      if (originalMapboxToken === undefined) delete process.env.MAPBOX_ACCESS_TOKEN
      else process.env.MAPBOX_ACCESS_TOKEN = originalMapboxToken
    }
  })

  it('uses a complete caller coordinate pair over a conflicting location label', async () => {
    const originalFetch = globalThis.fetch
    const originalToken = process.env.MAPBOX_ACCESS_TOKEN
    process.env.MAPBOX_ACCESS_TOKEN = 'pk.test_mapbox_token'
    const fetchCalls: Array<{ url: string; options?: RequestInit }> = []
    globalThis.fetch = (async (url: string | URL | Request, options?: RequestInit) => {
      fetchCalls.push({ url: url.toString(), options })
      return new Response(JSON.stringify({ results: [] }), { status: 200 })
    }) as typeof fetch
    try {
      const tool = locationEmbeddingsTool({ uiStream: { append: () => {}, update: () => {} } as any, fullResponse: '' })
      await tool.execute({ query: 'forests', location: 'Oregon', latitude: 33.4484, longitude: -112.074, apiKey: 'sk_test_api_key' })
      expect(fetchCalls.some(call => call.url.includes('api.mapbox.com'))).toBe(false)
      const request = fetchCalls.find(call => call.url.includes('/search-by-text'))
      const ring = JSON.parse(request?.options?.body as string).geometry.coordinates[0]
      expect(ring[0][0]).toBeLessThan(-112.074)
      expect(ring[1][0]).toBeGreaterThan(-112.074)
      expect(ring[0][1]).toBeCloseTo(33.3484, 4)
    } finally {
      globalThis.fetch = originalFetch
      if (originalToken === undefined) delete process.env.MAPBOX_ACCESS_TOKEN
      else process.env.MAPBOX_ACCESS_TOKEN = originalToken
    }
  })

  it('executes coordinate-based search-by-location query', async () => {
    const mockUiStream = {
      append: () => {},
      update: () => {}
    }

    const originalFetch = globalThis.fetch
    const fetchCalls: Array<{ url: string; options: any }> = []

    globalThis.fetch = (async (url: string | URL | Request, options?: RequestInit) => {
      const urlStr = url.toString()
      fetchCalls.push({ url: urlStr, options })

      if (urlStr.includes('/search-by-location')) {
        return new Response(
          JSON.stringify({
            results: [{ chip_id: 'chip_123', score: 0.95 }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      } else if (urlStr.includes('/chips/chip_123/thumbnail/url')) {
        return new Response(
          JSON.stringify({ url: 'https://cdn.embeddings.api.lgnd.ai/thumb1.png' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      return new Response('Not found', { status: 404 })
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: mockUiStream as any,
        fullResponse: ''
      })

      const result = await tool.execute({
        latitude: 34.0454501975,
        longitude: -118.259248828,
        top_k: 10,
        apiKey: 'sk_test_api_key'
      })

      expect(fetchCalls[0].url).toContain('/search-by-location')
      const sentBody = JSON.parse(fetchCalls[0].options.body)
      expect(sentBody.latitude).toBe(34.0454501975)
      expect(sentBody.longitude).toBe(-118.259248828)
      if ('error' in result) {
        throw new Error(`Unexpected tool error: ${result.error}`)
      }
      expect(result.images).toEqual(['https://cdn.embeddings.api.lgnd.ai/thumb1.png'])
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('handles API HTTP errors gracefully', async () => {
    const mockUiStream = {
      append: () => {},
      update: () => {}
    }

    const originalFetch = globalThis.fetch
    globalThis.fetch = (async () => {
      return new Response('Unauthorized key', { status: 401 })
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: mockUiStream as any,
        fullResponse: ''
      })

      const result = await tool.execute({
        query: 'construction sites',
        top_k: 5,
        apiKey: 'sk_test_api_key'
      })

      if (!('error' in result)) {
        throw new Error('Expected tool error payload')
      }
      expect(result.error).toContain('HTTP 401')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('returns a location error instead of retrying without geometry after a bounds error', async () => {
    const mockUiStream = {
      append: () => {},
      update: () => {}
    }

    const originalFetch = globalThis.fetch
    const fetchCalls: Array<{ url: string; options: any }> = []

    process.env.MAPBOX_ACCESS_TOKEN = 'pk.test_mapbox_token'

    globalThis.fetch = (async (url: string | URL | Request, options?: RequestInit) => {
      const urlStr = url.toString()
      fetchCalls.push({ url: urlStr, options })

      if (urlStr.includes('api.mapbox.com/geocoding')) {
        return new Response(
          JSON.stringify({
            features: [
              {
                center: [-120.5542, 43.8041],
                bbox: [-124.5662, 41.9918, -116.4635, 46.292]
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      } else if (urlStr.includes('/search-by-text')) {
        const body = JSON.parse(options?.body as string)
        if (body.geometry) {
          return new Response(
            JSON.stringify({
              error: {
                type: 'invalid_request_error',
                code: 'VALIDATION_ERROR',
                message: 'Search geometry does not intersect collection bounds.',
                param: 'geometry'
              }
            }),
            { status: 422, headers: { 'Content-Type': 'application/json' } }
          )
        }
        return new Response(
          JSON.stringify({
            results: [{ chip_id: 'chip_fallback_1', score: 0.88 }]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      } else if (urlStr.includes('/chips/chip_fallback_1/thumbnail/url')) {
        return new Response(
          JSON.stringify({ url: 'https://cdn.embeddings.api.lgnd.ai/fallback_thumb.png' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      return new Response('Not found', { status: 404 })
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: mockUiStream as any,
        fullResponse: ''
      })

      const result = await tool.execute({
        query: 'heavy machinery used to fell timber',
        location: 'Oregon',
        top_k: 10,
        apiKey: 'sk_test_api_key'
      })

      const textSearchCalls = fetchCalls.filter(c => c.url.includes('/search-by-text'))
      expect(textSearchCalls).toHaveLength(1)
      expect(JSON.parse(textSearchCalls[0].options.body).geometry).toBeDefined()
      expect('error' in result && result.error).toContain('outside the selected LGND collection bounds')
      expect('code' in result && result.code).toBe('COLLECTION_BOUNDS')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('returns explicit error when search-by-location is called without valid coordinates', async () => {
    const mockUiStream = {
      append: () => {},
      update: () => {}
    }

    const tool = locationEmbeddingsTool({
      uiStream: mockUiStream as any,
      fullResponse: ''
    })

    const result = await tool.execute({
      top_k: 5
    })

    if (!('error' in result)) {
      throw new Error('Expected tool error payload')
    }
    expect(result.error).toBe('Location search requires valid latitude and longitude coordinates.')
  })

  it('rejects text searches that would silently ignore a requested location', async () => {
    const mapboxNames = ['MAPBOX_ACCESS_TOKEN', 'NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN']
    const originalMapboxValues = mapboxNames.map(name => process.env[name])
    mapboxNames.forEach(name => { delete process.env[name] })
    const originalFetch = globalThis.fetch
    let fetchCalled = false
    globalThis.fetch = (async () => {
      fetchCalled = true
      return new Response('Unexpected request', { status: 500 })
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: { append: () => {}, update: () => {} } as any,
        fullResponse: ''
      })
      const coordinateResult = await tool.execute({
        query: 'solar farms',
        latitude: 40,
        longitude: -120,
        apiKey: 'sk_test'
      })
      const placeResult = await tool.execute({
        query: 'solar farms',
        location: 'Nevada',
        apiKey: 'sk_test'
      })

      expect('error' in coordinateResult && coordinateResult.error).toContain('HTTP 500')
      expect('error' in placeResult && placeResult.error).toContain('polygon boundary')
      expect(fetchCalled).toBe(true)
    } finally {
      globalThis.fetch = originalFetch
      mapboxNames.forEach((name, index) => {
        if (originalMapboxValues[index] === undefined) delete process.env[name]
        else process.env[name] = originalMapboxValues[index]
      })
    }
  })

  it('returns a clear configuration error without making an unauthenticated request', async () => {
    const names = ['LGND_EMBEDDINGS_API_KEY', 'EMBEDDINGS_API_KEY', 'LGND_API_KEY']
    const originalValues = names.map(name => process.env[name])
    names.forEach(name => { delete process.env[name] })
    const originalFetch = globalThis.fetch
    let fetchCalled = false
    globalThis.fetch = (async () => {
      fetchCalled = true
      return new Response('Unauthorized', { status: 401 })
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: { append: () => {}, update: () => {} } as any,
        fullResponse: ''
      })
      const result = await tool.execute({ query: 'forest canopy' })

      if (!('error' in result)) throw new Error('Expected missing-key error payload')
      expect(result.error).toContain('Set LGND_EMBEDDINGS_API_KEY')
      expect(fetchCalled).toBe(false)
    } finally {
      globalThis.fetch = originalFetch
      names.forEach((name, index) => {
        if (originalValues[index] === undefined) delete process.env[name]
        else process.env[name] = originalValues[index]
      })
    }
  })

  it('returns human-friendly error message when search-by-location returns 422 bounds error', async () => {
    const mockUiStream = {
      append: () => {},
      update: () => {}
    }

    const originalFetch = globalThis.fetch
    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({
          error: {
            message: 'Search geometry does not intersect collection bounds.'
          }
        }),
        { status: 422, headers: { 'Content-Type': 'application/json' } }
      )
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: mockUiStream as any,
        fullResponse: ''
      })

      const result = await tool.execute({
        latitude: 45.5152,
        longitude: -122.6784,
        top_k: 5,
        apiKey: 'sk_test_api_key'
      })

      if (!('error' in result)) {
        throw new Error('Expected tool error payload')
      }
      expect(result.error).toContain('outside the selected LGND collection bounds')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  it('formats formattedResult as structured text summary rather than raw json code block', async () => {
    const mockUiStream = {
      append: () => {},
      update: () => {}
    }

    const originalFetch = globalThis.fetch
    globalThis.fetch = (async (url: string | URL | Request) => {
      const urlStr = url.toString()
      if (urlStr.includes('/search-by-location')) {
        return new Response(
          JSON.stringify({
            data: [
              {
                object: 'search_result',
                chip_id: 'chip_0d932d7b43bf2e35c3c8646f0a3ead6a',
                score: 0.43325,
                datetime: '2020-07-14T00:00:00Z',
                collection: 'naip',
                centroid: { type: 'Point', coordinates: [-124.0172, 40.8893] }
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      } else if (urlStr.includes('/chips/')) {
        return new Response(
          JSON.stringify({ url: 'https://api-cdn.lgnd.ai/thumbnails/chips/1.jpg' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      return new Response('Not found', { status: 404 })
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: mockUiStream as any,
        fullResponse: ''
      })

      const result = await tool.execute({
        latitude: 40.8893,
        longitude: -124.0172,
        top_k: 1,
        apiKey: 'sk_test_api_key'
      })

      if ('error' in result) {
        throw new Error(`Unexpected tool error: ${result.error}`)
      }
      expect(result.formattedResult).not.toContain('```json')
      expect(result.formattedResult).toContain('Chip ID: chip_0d932d7b43bf2e35c3c8646f0a3ead6a')
      expect(result.formattedResult).toContain('Collection: naip')
      expect(result.indexedChips.length).toBe(1)
      expect(result.indexedChips[0].chip_id).toBe('chip_0d932d7b43bf2e35c3c8646f0a3ead6a')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('Location Embeddings Tool with drawn areas', () => {
  it('uses the latest drawn polygon as the LGND search geometry when no location is given', async () => {
    const polygon = [[[-122.5, 37.7], [-122.3, 37.7], [-122.3, 37.9], [-122.5, 37.9], [-122.5, 37.7]]]
    const originalFetch = globalThis.fetch
    const bodies: any[] = []
    globalThis.fetch = (async (url: string | URL | Request, options?: RequestInit) => {
      const urlStr = url.toString()
      if (urlStr.includes('/search-by-text')) {
        bodies.push(JSON.parse(String(options?.body)))
        return new Response(JSON.stringify({ results: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response('Not found', { status: 404 })
    }) as typeof fetch

    try {
      const tool = locationEmbeddingsTool({
        uiStream: { append: () => {}, update: () => {} } as any,
        fullResponse: '',
        drawnFeatures: [
          { id: 'line', type: 'LineString', measurement: '1 km', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } },
          { id: 'aoi', type: 'Polygon', measurement: '4 km²', geometry: { type: 'Polygon', coordinates: polygon } }
        ]
      })
      const result: any = await tool.execute({ query: 'construction sites', apiKey: 'sk_test' })

      expect(bodies[0].geometry).toEqual({ type: 'Polygon', coordinates: polygon })
      expect(result.latitude).toBeCloseTo(37.8)
      expect(result.longitude).toBeCloseTo(-122.4)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('LGND shared status and transport', () => {
  it('does not make a request for an explicitly missing collection', async () => {
    const oldFetch = globalThis.fetch
    const oldKey = process.env.LGND_EMBEDDINGS_API_KEY
    delete process.env.LGND_EMBEDDINGS_API_KEY
    let called = false
    globalThis.fetch = (async () => { called = true; return new Response('{}') }) as typeof fetch
    try {
      const tool = locationEmbeddingsTool({ uiStream: { append: () => {}, update: () => {} } as any, fullResponse: '' })
      const result = await tool.execute({ query: 'forests', collectionId: '', apiKey: 'key' })
      expect(result.status).toBe('unconfigured')
      expect('code' in result && result.code).toBe('MISSING_COLLECTION')
      expect(called).toBe(false)
    } finally { globalThis.fetch = oldFetch; if (oldKey !== undefined) process.env.LGND_EMBEDDINGS_API_KEY = oldKey }
  })

  it('classifies unrelated HTTP 422 errors generically and redacts credentials', async () => {
    const { classifyLgndError } = await import('../lib/agents/tools/lgnd-evidence')
    const result = classifyLgndError({ status: 422, body: 'bad query' }, 'test-collection')
    expect(result.code).toBe('VALIDATION_ERROR')
    const { requestLgnd } = await import('../lib/agents/tools/lgnd-client')
    const oldFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response('Authorization: Bearer sk_hidden', { status: 401 })) as typeof fetch
    try {
      const response = await requestLgnd({ endpoint: 'https://example.test', apiKey: 'sk_hidden' })
      expect(response.ok).toBe(false)
      if (!response.ok) expect(response.error.body).not.toContain('sk_hidden')
    } finally { globalThis.fetch = oldFetch }
  })
})
