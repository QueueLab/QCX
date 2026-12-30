import { describe, expect, it } from 'bun:test'
import { parseLegendGeoResult } from '../lib/legend-geo/normalize'

describe('Legend Geo result normalization', () => {
  it('normalizes MCP rows and keeps previews paired with their matching chip metadata', () => {
    const result = parseLegendGeoResult({
      results: [
        { chip_id: 'a', collection: 'naip', datetime: '2024-01-02T00:00:00Z', score: 0.91, centroid: { type: 'Point', coordinates: [-120, 40] }, thumbnail_url: 'https://images.example/a.jpg' },
        { chip_id: 'b', collection: 'naip', score: 0.8 },
        { chip_id: 'c', collection: 'naip', score: 0.7, preview_url: 'https://images.example/c.jpg' },
        { chip_id: 'd', collection: 'naip', score: 0.6 }
      ]
    }, '', 4)

    expect(result.results).toHaveLength(3)
    expect(result.images).toEqual(['https://images.example/a.jpg', 'https://images.example/c.jpg'])
    expect(result.indexedChips.map(chip => chip.chip_id)).toEqual(['a', 'c'])
    expect(result.formattedResult).toContain('Chip ID: a')
    expect(result.formattedResult).toContain('Centroid: [40, -120]')
  })

  it('parses JSON returned in MCP text content and safely falls back to plain text', () => {
    expect(parseLegendGeoResult(undefined, '{"items":[{"id":"one"}]}').results[0]?.chip_id).toBe('one')
    expect(parseLegendGeoResult(undefined, 'No matching imagery').formattedResult).toBe('No matching imagery')
  })

  it('rejects out-of-range centroids but preserves valid zero coordinates', () => {
    const result = parseLegendGeoResult([
      { id: 'bad', centroid: { type: 'Point', coordinates: [0, 91] } },
      { id: 'zero', centroid: { type: 'Point', coordinates: [0, 0] } }
    ], '')
    expect(result.results[0]?.centroid).toBeNull()
    expect(result.results[1]?.centroid?.coordinates).toEqual([0, 0])
  })

  it('ignores malformed rows and caps results to three', () => {
    const result = parseLegendGeoResult([null, { id: 'one' }, { id: 'two' }, { id: 'three' }, { id: 'four' }], '', 9)
    expect(result.results.map(item => item.chip_id)).toEqual(['one', 'two', 'three'])
  })
})
