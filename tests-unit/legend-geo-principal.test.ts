import { describe, expect, it } from 'bun:test'
import { legendGeoGrantBelongsToPrincipal } from '../lib/legend-geo/principal'

describe('Legend Geo grant principal binding', () => {
  it('accepts a grant only for the exact Clerk identity that authorized it', () => {
    expect(legendGeoGrantBelongsToPrincipal('user_old', 'user_old')).toBe(true)
    expect(legendGeoGrantBelongsToPrincipal('user_old', 'user_replacement')).toBe(false)
    expect(legendGeoGrantBelongsToPrincipal(null, 'user_replacement')).toBe(false)
    expect(legendGeoGrantBelongsToPrincipal('user_old', null)).toBe(false)
  })
})
