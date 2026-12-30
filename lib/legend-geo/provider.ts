import { db } from '@/lib/db'
import { legendGeoOAuthTokens } from '@/lib/db/schema'
import { decrypt, encrypt } from '@/lib/utils/encryption'
import { eq } from 'drizzle-orm'
import type {
  OAuthClientInformationMixed,
  OAuthClientMetadata,
  OAuthTokens
} from '@modelcontextprotocol/sdk/shared/auth.js'
import type { OAuthClientProvider, OAuthDiscoveryState } from '@modelcontextprotocol/sdk/client/auth.js'

const MCP_URL = 'https://geo.legend.earth/mcp'

export class LegendGeoOAuthProvider implements OAuthClientProvider {
  private authorizationUrl?: URL

  constructor(
    private readonly userId: string,
    private readonly redirectUrlValue: string
  ) {}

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
    return row
  }

  private async save(values: Partial<typeof legendGeoOAuthTokens.$inferInsert>) {
    await db.insert(legendGeoOAuthTokens)
      .values({ userId: this.userId, ...values })
      .onConflictDoUpdate({
        target: legendGeoOAuthTokens.userId,
        set: { ...values, updatedAt: new Date() }
      })
  }

  async state() {
    const row = await this.row()
    return row?.state || ''
  }

  async saveState(state: string) {
    await this.save({ state })
  }

  async clientInformation(): Promise<OAuthClientInformationMixed | undefined> {
    const row = await this.row()
    const stored = decrypt(row?.clientInformation)
    if (!stored) return undefined
    try {
      return JSON.parse(stored) as OAuthClientInformationMixed
    } catch {
      return undefined
    }
  }

  async saveClientInformation(value: OAuthClientInformationMixed) {
    await this.save({ clientInformation: encrypt(JSON.stringify(value)) })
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
    await this.save({ tokens: encrypt(JSON.stringify(tokens)) })
  }

  async saveCodeVerifier(codeVerifier: string) {
    await this.save({ codeVerifier: encrypt(codeVerifier) })
  }

  async codeVerifier() {
    const row = await this.row()
    return decrypt(row?.codeVerifier) || ''
  }

  async saveDiscoveryState(state: OAuthDiscoveryState) {
    await this.save({ discoveryState: state })
  }

  async discoveryState() {
    const row = await this.row()
    return row?.discoveryState as OAuthDiscoveryState | undefined
  }

  async redirectToAuthorization(url: URL) {
    this.authorizationUrl = url
  }

  getAuthorizationUrl() {
    return this.authorizationUrl?.toString()
  }

  async clearTransientState() {
    await this.save({ state: null, codeVerifier: null })
  }

  async disconnect() {
    await db.delete(legendGeoOAuthTokens).where(eq(legendGeoOAuthTokens.userId, this.userId))
  }
}

export { MCP_URL }
