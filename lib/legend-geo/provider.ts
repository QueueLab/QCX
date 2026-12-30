import { and, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { legendGeoOAuthTokens } from '@/lib/db/schema'
import { legendGeoGrantBelongsToPrincipal } from '@/lib/legend-geo/principal'
import { decrypt, encrypt } from '@/lib/utils/encryption'
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens
} from '@modelcontextprotocol/sdk/shared/auth.js'
import type { OAuthClientProvider, OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js'

export const MCP_URL = 'https://geo.legend.earth/mcp'

type InvalidationScope = 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'

export class LegendGeoOAuthProvider implements OAuthClientProvider {
  private authorizationUrl?: URL
  private connectionGeneration?: string

  constructor(
    private readonly userId: string,
    private readonly clerkUserId: string,
    private readonly redirectUrlValue: string,
    private readonly allowInteractiveAuthorization = false,
    generation?: string
  ) {
    this.connectionGeneration = generation
  }

  get redirectUrl() {
    return this.redirectUrlValue
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: 'QCX Planetary Copilot',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      redirect_uris: [this.redirectUrlValue]
    }
  }

  private async row() {
    const [row] = await db.select().from(legendGeoOAuthTokens)
      .where(eq(legendGeoOAuthTokens.userId, this.userId)).limit(1)
    if (row && !legendGeoGrantBelongsToPrincipal(row.clerkUserId, this.clerkUserId)) {
      // An email-matched QCX user row may be reassigned to a different Clerk identity.
      // Never expose or reuse the prior principal's Legend Geo grant.
      await db.delete(legendGeoOAuthTokens).where(and(
        eq(legendGeoOAuthTokens.userId, this.userId),
        eq(legendGeoOAuthTokens.clerkUserId, row.clerkUserId),
        eq(legendGeoOAuthTokens.generation, row.generation)
      ))
      if (this.connectionGeneration === row.generation) this.connectionGeneration = undefined
      return undefined
    }
    if (!this.connectionGeneration && row?.generation) this.connectionGeneration = row.generation
    return row
  }

  async initialize() {
    await this.row()
    return this.connectionGeneration
  }

  private async update(values: Partial<typeof legendGeoOAuthTokens.$inferInsert>) {
    const generation = this.connectionGeneration || await this.initialize()
    if (!generation) return
    await db.update(legendGeoOAuthTokens)
      .set({ ...values, updatedAt: new Date() })
      .where(and(
        eq(legendGeoOAuthTokens.userId, this.userId),
        eq(legendGeoOAuthTokens.clerkUserId, this.clerkUserId),
        eq(legendGeoOAuthTokens.generation, generation)
      ))
  }

  /** Begin an interactive authorization epoch. Later async OAuth writes are fenced by its generation. */
  async beginAuthorization(state: string, generation: string) {
    this.connectionGeneration = generation
    await db.insert(legendGeoOAuthTokens)
      .values({ userId: this.userId, clerkUserId: this.clerkUserId, generation, state, codeVerifier: null })
      .onConflictDoUpdate({
        target: legendGeoOAuthTokens.userId,
        set: {
          clerkUserId: this.clerkUserId,
          generation,
          state,
          codeVerifier: null,
          tokens: null,
          clientInformation: null,
          clientRedirectUri: null,
          discoveryState: null,
          updatedAt: new Date()
        }
      })
  }

  async state() {
    const row = await this.row()
    return row?.state || ''
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    const row = await this.row()
    const stored = decrypt(row?.clientInformation)
    if (!stored) return undefined
    try {
      const information = JSON.parse(stored) as OAuthClientInformationMixed
      // A client's refresh token is bound to its registration, so retain that client while connected.
      // For an incomplete login, re-register when the app's public callback origin changes.
      if (row?.clientRedirectUri !== this.redirectUrlValue && !row?.tokens) return undefined
      return information
    } catch {
      return undefined
    }
  }

  async saveClientInformation(value: OAuthClientInformationMixed) {
    await this.update({
      clientInformation: encrypt(JSON.stringify(value)),
      clientRedirectUri: this.redirectUrlValue
    })
  }

  async tokens(): Promise<OAuthTokens | undefined> {
    const row = await this.row()
    const stored = decrypt(row?.tokens)
    if (!stored) return undefined
    try {
      return JSON.parse(stored) as OAuthTokens
    } catch {
      return undefined
    }
  }

  async saveTokens(tokens: OAuthTokens) {
    // Update-only and generation-fenced: a late refresh cannot recreate a disconnected row
    // or overwrite credentials from a newer connection attempt.
    await this.update({ tokens: encrypt(JSON.stringify(tokens)) })
  }

  async saveCodeVerifier(codeVerifier: string) {
    if (!this.allowInteractiveAuthorization) {
      throw new Error('Connect Legend Geo from Settings before using it in chat.')
    }
    await this.update({ codeVerifier: encrypt(codeVerifier) })
  }

  async codeVerifier() {
    const row = await this.row()
    return decrypt(row?.codeVerifier) || ''
  }

  async saveDiscoveryState(state: OAuthDiscoveryState) {
    await this.update({ discoveryState: state })
  }

  async discoveryState() {
    const row = await this.row()
    return row?.discoveryState as OAuthDiscoveryState | undefined
  }

  async redirectToAuthorization(url: URL) {
    if (!this.allowInteractiveAuthorization) {
      throw new Error('Connect Legend Geo from Settings before using it in chat.')
    }
    this.authorizationUrl = url
  }

  getAuthorizationUrl() {
    return this.authorizationUrl?.toString()
  }

  async clearTransientState() {
    await this.update({ state: null, codeVerifier: null })
  }

  async invalidateCredentials(scope: InvalidationScope) {
    if (scope === 'tokens') {
      await this.update({ tokens: null })
    } else if (scope === 'all') {
      // Keep state so the SDK can restart authorization with the same CSRF value.
      await this.update({ tokens: null, clientInformation: null, clientRedirectUri: null, codeVerifier: null, discoveryState: null })
    } else if (scope === 'client') {
      await this.update({ clientInformation: null, clientRedirectUri: null })
    } else if (scope === 'verifier') {
      await this.update({ codeVerifier: null })
    } else if (scope === 'discovery') {
      await this.update({ discoveryState: null })
    }
  }

  async disconnect() {
    // row() removes a stale grant if the internal QCX row was rebound to a new Clerk identity.
    await this.row()
    await db.delete(legendGeoOAuthTokens).where(and(
      eq(legendGeoOAuthTokens.userId, this.userId),
      eq(legendGeoOAuthTokens.clerkUserId, this.clerkUserId)
    ))
  }
}
