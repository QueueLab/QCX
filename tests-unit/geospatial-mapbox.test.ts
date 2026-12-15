import { describe, expect, it, mock } from 'bun:test'

mock.module('ai/rsc', () => ({
  createStreamableValue: (value: any) => ({ value, update: () => {}, done: () => {} }),
  createStreamableUI: () => ({ append: () => {}, update: () => {} })
}))
mock.module('@/components/message', () => ({ BotMessage: () => null }))
mock.module('@/lib/actions/users', () => ({ getSelectedModel: async () => 'test-model' }))

const { runMapboxQuery, geospatialTool } = await import('../lib/agents/tools/geospatial')

function mockFetch(handler: (url: URL) => any) {
  const calls: URL[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = new URL(input.toString())
    calls.push(url)
    const body = handler(url)
    return body === undefined
      ? new Response('Not found', { status: 404 })
      : new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  return { calls, restore: () => { globalThis.fetch = original } }
}

const geocodeFeature = (name: string, longitude: number, latitude: number) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [longitude, latitude] },
  properties: { name, full_address: `${name}, Somewhere`, coordinates: { longitude, latitude } }
})

describe('Mapbox geospatial tool', () => {
  it('resolves landmarks via the Mapbox Search Box API', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'sk.test'
    const { calls, restore } = mockFetch(url =>
      url.pathname === '/search/searchbox/v1/forward'
        ? { features: [geocodeFeature('Eiffel Tower', 2.2945, 48.8584)] }
        : undefined
    )
    try {
      const result = await runMapboxQuery({ queryType: 'geocode', location: 'Eiffel Tower' } as any)
      expect(calls[0].searchParams.get('q')).toBe('Eiffel Tower')
      expect(calls[0].searchParams.get('access_token')).toBe('sk.test')
      expect(result.location).toMatchObject({ place_name: 'Eiffel Tower', latitude: 48.8584, longitude: 2.2945 })
    } finally {
      restore()
    }
  })

  it('searches POIs and falls back to geocoding when Search Box has no matches', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'sk.test'
    const { calls, restore } = mockFetch(url => {
      if (url.pathname === '/search/searchbox/v1/forward') return { features: [] }
      if (url.pathname === '/search/geocode/v6/forward') return { features: [geocodeFeature('Union Square', -122.4075, 37.788)] }
    })
    try {
      const result = await runMapboxQuery({ queryType: 'search', query: 'Union Square', maxResults: 3 } as any)
      expect(calls.map(c => c.pathname)).toEqual(['/search/searchbox/v1/forward', '/search/geocode/v6/forward'])
      expect(result.results).toHaveLength(1)
      expect(result.location.place_name).toBe('Union Square')
    } finally {
      restore()
    }
  })

  it('returns route distance and duration for directions', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'sk.test'
    const { calls, restore } = mockFetch(url => {
      if (url.pathname === '/search/geocode/v6/forward') {
        return url.searchParams.get('q') === 'LAX'
          ? { features: [geocodeFeature('LAX', -118.4085, 33.9416)] }
          : { features: [geocodeFeature('Hollywood', -118.3287, 34.0928)] }
      }
      if (url.pathname.startsWith('/directions/v5/mapbox/walking/')) {
        return {
          routes: [{
            distance: 25_432,
            duration: 1_860,
            legs: [{ steps: [{ maneuver: { instruction: 'Head north on World Way' } }, { maneuver: { instruction: 'Arrive at Hollywood' } }] }]
          }]
        }
      }
    })
    try {
      const result = await runMapboxQuery({ queryType: 'directions', origin: 'LAX', destination: 'Hollywood', mode: 'walking' } as any)
      expect(calls.at(-1)!.pathname).toBe('/directions/v5/mapbox/walking/-118.4085,33.9416;-118.3287,34.0928')
      expect(calls.at(-1)!.searchParams.get('steps')).toBe('true')
      expect(result.route).toMatchObject({
        distanceKm: 25.4,
        durationMin: 31,
        profile: 'walking',
        steps: ['Head north on World Way', 'Arrive at Hollywood']
      })
      expect(result.location.place_name).toBe('Hollywood')
    } finally {
      restore()
    }
  })

  it('falls back to a driving route with a note for transit requests', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'sk.test'
    const { calls, restore } = mockFetch(url => {
      if (url.pathname === '/search/searchbox/v1/forward') return { features: [geocodeFeature('Stop', -118.3, 34.0)] }
      if (url.pathname.startsWith('/directions/v5/mapbox/driving/')) return { routes: [{ distance: 1000, duration: 120, legs: [] }] }
    })
    try {
      const result = await runMapboxQuery({ queryType: 'directions', origin: 'A', destination: 'B', mode: 'transit' } as any)
      expect(calls.at(-1)!.pathname.startsWith('/directions/v5/mapbox/driving/')).toBe(true)
      expect(result.route?.note).toContain('transit')
    } finally {
      restore()
    }
  })

  it('maps a "latitude, longitude" location at those exact coordinates instead of searching for the text', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'sk.test'
    const { calls, restore } = mockFetch(url => {
      if (url.pathname.endsWith('/forward')) return { features: [] }
      if (url.pathname === '/search/geocode/v6/reverse') return { features: [geocodeFeature('Murrieta', -117.2, 33.55)] }
    })
    try {
      for (const queryType of ['map', 'geocode']) {
        calls.length = 0
        const result = await runMapboxQuery({ queryType, location: '33.458590, -117.208541' } as any)
        expect(calls.map(c => c.pathname)).toEqual(['/search/geocode/v6/reverse'])
        expect(calls[0].searchParams.get('latitude')).toBe('33.45859')
        expect(calls[0].searchParams.get('longitude')).toBe('-117.208541')
        expect(result.location).toMatchObject({ place_name: 'Murrieta', latitude: 33.45859, longitude: -117.208541 })
        expect(result.results).toHaveLength(1)
      }
    } finally {
      restore()
    }
  })

  it('still returns the coordinates when the reverse lookup for a coordinate location fails', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'sk.test'
    const { calls, restore } = mockFetch(() => undefined)
    try {
      const result = await runMapboxQuery({ queryType: 'map', location: '-6.1661,39.2077' } as any)
      expect(calls.map(c => c.pathname)).toEqual(['/search/geocode/v6/reverse'])
      expect(result.location).toMatchObject({ place_name: '-6.1661, 39.2077', latitude: -6.1661, longitude: 39.2077 })
    } finally {
      restore()
    }
  })

  it('routes from a coordinate origin without geocoding it as text', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'sk.test'
    const { calls, restore } = mockFetch(url => {
      if (url.pathname === '/search/geocode/v6/reverse') return { features: [] }
      if (url.pathname === '/search/searchbox/v1/forward') {
        return url.searchParams.get('q') === 'Temecula' ? { features: [geocodeFeature('Temecula', -117.15, 33.49)] } : { features: [] }
      }
      if (url.pathname.startsWith('/directions/v5/mapbox/driving/')) return { routes: [{ distance: 9000, duration: 600, legs: [] }] }
    })
    try {
      const result = await runMapboxQuery({ queryType: 'directions', origin: '33.458590, -117.208541', destination: 'Temecula' } as any)
      expect(calls.filter(c => c.pathname.endsWith('/forward')).map(c => c.searchParams.get('q'))).toEqual(['Temecula'])
      expect(calls.at(-1)!.pathname).toBe('/directions/v5/mapbox/driving/-117.208541,33.45859;-117.15,33.49')
      expect(result.route).toMatchObject({ distanceKm: 9, origin: '33.45859, -117.208541', destination: 'Temecula, Somewhere' })
    } finally {
      restore()
    }
  })

  it('keeps searching text that only looks like an out-of-range coordinate pair', async () => {
    process.env.MAPBOX_ACCESS_TOKEN = 'sk.test'
    const { calls, restore } = mockFetch(url =>
      url.pathname === '/search/searchbox/v1/forward' ? { features: [geocodeFeature('Somewhere', 10, 20)] } : undefined
    )
    try {
      const result = await runMapboxQuery({ queryType: 'geocode', location: '120.5, 45.2' } as any)
      expect(calls.map(c => c.pathname)).toEqual(['/search/searchbox/v1/forward'])
      expect(calls[0].searchParams.get('q')).toBe('120.5, 45.2')
      expect(result.location.place_name).toBe('Somewhere')
    } finally {
      restore()
    }
  })

  it('never puts a secret token into the static map URL', async () => {
    const saved = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN
    process.env.MAPBOX_ACCESS_TOKEN = 'sk.secret'
    process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN = 'sk.misconfigured'
    const { restore } = mockFetch(url =>
      url.pathname === '/search/searchbox/v1/forward' ? { features: [geocodeFeature('Paris', 2.35, 48.85)] } : undefined
    )
    try {
      const result = await runMapboxQuery({ queryType: 'map', location: 'Paris' } as any)
      expect(result.mapUrl).toBeUndefined()
      process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN = 'pk.public'
      const withPublic = await runMapboxQuery({ queryType: 'map', location: 'Paris' } as any)
      expect(withPublic.mapUrl).toContain('access_token=pk.public')
    } finally {
      restore()
      if (saved) process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN = saved
      else delete process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN
    }
  })

  it('returns a MAP_QUERY_TRIGGER envelope with an error when Mapbox is not configured', async () => {
    const saved = { a: process.env.MAPBOX_ACCESS_TOKEN, b: process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN }
    delete process.env.MAPBOX_ACCESS_TOKEN
    delete process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN
    try {
      const tool = geospatialTool({ uiStream: { append: () => {}, update: () => {} } as any, mapProvider: 'mapbox' as any })
      const result = await tool.execute({ queryType: 'geocode', location: 'Paris' } as any)
      expect(result.type).toBe('MAP_QUERY_TRIGGER')
      expect(result.mcp_response).toBeNull()
      expect(result.error).toContain('MAPBOX_ACCESS_TOKEN')
    } finally {
      if (saved.a) process.env.MAPBOX_ACCESS_TOKEN = saved.a
      if (saved.b) process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN = saved.b
    }
  })
})
