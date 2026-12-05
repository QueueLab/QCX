export interface LatitudeLongitude {
  latitude: number
  longitude: number
}

export function isFiniteCoordinate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function isValidLatitude(value: unknown): value is number {
  return isFiniteCoordinate(value) && value >= -90 && value <= 90
}

export function isValidLongitude(value: unknown): value is number {
  return isFiniteCoordinate(value) && value >= -180 && value <= 180
}

export function isValidLatitudeLongitude(value: unknown): value is LatitudeLongitude {
  if (!value || typeof value !== 'object') return false
  const coordinates = value as Partial<LatitudeLongitude>
  return isValidLatitude(coordinates.latitude) && isValidLongitude(coordinates.longitude)
}

export function isValidGeoJsonPosition(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length >= 2 && isValidLongitude(value[0]) && isValidLatitude(value[1])
}
