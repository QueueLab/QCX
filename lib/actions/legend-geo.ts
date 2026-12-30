'use server'

import { randomBytes } from 'crypto'
import { headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { users } from '@/lib/db/schema'
import { getClerkUserIdOnServer, getCurrentUserIdOnServer } from '@/lib/auth/get-current-user'
import { auth } from '@modelcontextprotocol/sdk/client/auth.js'
import { LegendGeoOAuthProvider, MCP_URL } from '@/lib/legend-geo/provider'

async function getRedirectUri() {
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '')
  if (configuredUrl) return `${configuredUrl}/api/legend-geo/callback`
  const requestHeaders = await headers()
  const host = requestHeaders.get('x-forwarded-host') || requestHeaders.get('host')
  if (!host) throw new Error('Could not determine the application URL for Legend Geo sign-in.')
  const proto = requestHeaders.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}/api/legend-geo/callback`
}

export async function startLegendGeoConnection(): Promise<{ url?: string; error?: string; authRequired?: boolean }> {
  const [userId, clerkUserId] = await Promise.all([
    getCurrentUserIdOnServer(),
    getClerkUserIdOnServer()
  ])
  if (!userId || !clerkUserId) return { authRequired: true, error: 'Please sign in to connect Legend Geo.' }

  try {
    // Persist the user's plugin choice before the browser leaves for OAuth, so the
    // callback returns with Legend Geo active in chat.
    await db.update(users).set({ selectedModel: 'Legend Geo' }).where(eq(users.id, userId))
    revalidatePath('/settings')

    const provider = new LegendGeoOAuthProvider(userId, clerkUserId, await getRedirectUri(), true)
    await provider.beginAuthorization(
      randomBytes(32).toString('base64url'),
      randomBytes(24).toString('base64url')
    )
    const result = await auth(provider, { serverUrl: MCP_URL })
    if (result === 'AUTHORIZED') return { url: '/settings?legend_geo_connected=1' }
    const url = provider.getAuthorizationUrl()
    if (!url) throw new Error('Legend Geo authorization did not return a sign-in URL.')
    return { url }
  } catch (error) {
    console.error('[LegendGeo] Failed to start MCP OAuth:', error)
    return { error: 'Could not start Legend Geo sign-in. Please try again.' }
  }
}

export async function getLegendGeoConnectionStatus(): Promise<{ connected: boolean }> {
  const [userId, clerkUserId] = await Promise.all([
    getCurrentUserIdOnServer(),
    getClerkUserIdOnServer()
  ])
  if (!userId || !clerkUserId) return { connected: false }
  try {
    const provider = new LegendGeoOAuthProvider(userId, clerkUserId, await getRedirectUri())
    return { connected: Boolean((await provider.tokens())?.access_token) }
  } catch (error) {
    console.error('[LegendGeo] Failed to read connection status:', error)
    return { connected: false }
  }
}

export async function disconnectLegendGeo(): Promise<{ success: boolean }> {
  const [userId, clerkUserId] = await Promise.all([
    getCurrentUserIdOnServer(),
    getClerkUserIdOnServer()
  ])
  if (!userId || !clerkUserId) return { success: false }
  try {
    await new LegendGeoOAuthProvider(userId, clerkUserId, await getRedirectUri()).disconnect()
    revalidatePath('/settings')
    return { success: true }
  } catch (error) {
    console.error('[LegendGeo] Failed to disconnect:', error)
    return { success: false }
  }
}
