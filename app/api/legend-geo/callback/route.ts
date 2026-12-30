import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@modelcontextprotocol/sdk/client/auth.js'
import { getClerkUserIdOnServer, getCurrentUserIdOnServer } from '@/lib/auth/get-current-user'
import { LegendGeoOAuthProvider, MCP_URL } from '@/lib/legend-geo/provider'

export async function GET(request: NextRequest) {
  const settingsUrl = new URL('/settings', request.url)
  try {
    const [userId, clerkUserId] = await Promise.all([
      getCurrentUserIdOnServer(),
      getClerkUserIdOnServer()
    ])
    if (!userId || !clerkUserId) return NextResponse.redirect(new URL('/sign-in', request.url))

    const { searchParams } = new URL(request.url)
    const code = searchParams.get('code')
    const state = searchParams.get('state')
    const oauthError = searchParams.get('error')
    if (oauthError) {
      settingsUrl.searchParams.set('legend_geo_error', 'authorization_denied')
      return NextResponse.redirect(settingsUrl)
    }
    if (!code || !state) return NextResponse.json({ error: 'Missing OAuth callback parameters.' }, { status: 400 })

    const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') || new URL(request.url).origin
    const redirectUri = `${appUrl}/api/legend-geo/callback`
    const provider = new LegendGeoOAuthProvider(userId, clerkUserId, redirectUri, true)
    if (!await provider.initialize()) return NextResponse.json({ error: 'No pending Legend Geo authorization.' }, { status: 400 })
    if (state !== await provider.state()) return NextResponse.json({ error: 'OAuth state validation failed.' }, { status: 400 })

    await auth(provider, { serverUrl: MCP_URL, authorizationCode: code })
    await provider.clearTransientState()
    settingsUrl.searchParams.set('legend_geo_connected', '1')
    return NextResponse.redirect(settingsUrl)
  } catch (error) {
    console.error('[LegendGeoCallback] MCP OAuth callback failed:', error)
    settingsUrl.searchParams.set('legend_geo_error', 'connection_failed')
    return NextResponse.redirect(settingsUrl)
  }
}
