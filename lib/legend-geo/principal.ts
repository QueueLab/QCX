/** Returns true only when a stored Legend Geo grant belongs to the active Clerk identity. */
export function legendGeoGrantBelongsToPrincipal(
  grantClerkUserId: string | null | undefined,
  activeClerkUserId: string | null | undefined
): boolean {
  return Boolean(grantClerkUserId && activeClerkUserId && grantClerkUserId === activeClerkUserId)
}
