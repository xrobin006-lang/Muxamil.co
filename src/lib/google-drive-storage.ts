import {
  createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual,
} from 'node:crypto'
import { supabase, storageUpload, storagePublicUrl } from '@/lib/supabase'

const PREFIX = 'mux:drive:connection:'
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files'
const TOKEN_API = 'https://oauth2.googleapis.com/token'
const USER_INFO_API = 'https://www.googleapis.com/oauth2/v3/userinfo'
const QUOTA_REFRESH_MS = 15 * 60 * 1000
const MIN_FREE_BYTES = 256 * 1024 * 1024
const FOLDER_NAME = 'Muxamil.co Media'

export type DriveConnection = {
  connectionKey: string
  googleUserId: string
  email: string
  displayName: string
  folderId: string
  encryptedRefreshToken: string
  mediaSigningSecret: string
  enabledForWrites: boolean
  connectedAt: string
  lastUsedAt: string | null
  lastError: string | null
  quotaLimitBytes: number | null
  quotaUsedBytes: number | null
  quotaCheckedAt: string | null
}

type DriveUserInfo = { sub?: string; email?: string; email_verified?: boolean; name?: string }
type DriveAbout = {
  user?: { displayName?: string; emailAddress?: string }
  storageQuota?: { limit?: string; usage?: string; usageInDrive?: string }
}
type DriveFile = { id?: string; name?: string; size?: string; mimeType?: string }
type TokenResponse = { access_token?: string; expires_in?: number; error?: string; error_description?: string }

const tokenCache = new Map<string, { token: string; expiresAt: number }>()

export type GoogleDriveOAuthConfig = { clientId: string; clientSecret: string; redirectUri: string }

export function getGoogleDriveOAuthConfig(): GoogleDriveOAuthConfig | null {
  const clientId = process.env.GOOGLE_DRIVE_CLIENT_ID?.trim()
  const clientSecret = process.env.GOOGLE_DRIVE_CLIENT_SECRET?.trim()
  const redirectUri = process.env.GOOGLE_DRIVE_REDIRECT_URI?.trim()
  if (!clientId || !clientSecret || !redirectUri) return null
  try {
    const callback = new URL(redirectUri)
    if (callback.protocol !== 'https:' || callback.pathname !== '/api/admin/storage/google/callback') return null
  } catch {
    return null
  }
  return { clientId, clientSecret, redirectUri }
}

function encryptionKey(): Buffer {
  const secret = process.env.SESSION_SECRET
  if (!secret || Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 bytes before Google Drive can be used.')
  }
  return createHmac('sha256', secret).update('muxamil/google-drive/refresh-token/aes-256-gcm/v1').digest()
}

function encryptToken(token: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.')
}

function decryptToken(value: string): string {
  const [iv, tag, ciphertext, extra] = value.split('.')
  if (!iv || !tag || !ciphertext || extra !== undefined) throw new Error('Stored Google credentials are invalid. Reconnect this account.')
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'))
    decipher.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8')
  } catch {
    throw new Error('Google credentials could not be decrypted. Reconnect this account.')
  }
}

function sectionFor(key: string): string {
  if (!/^[a-f0-9]{24}$/.test(key)) throw new Error('Invalid Google Drive account.')
  return PREFIX + key
}

function parseConnection(value: unknown): DriveConnection | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const x = value as Partial<DriveConnection>
  if (
    typeof x.connectionKey !== 'string' || !/^[a-f0-9]{24}$/.test(x.connectionKey) ||
    typeof x.googleUserId !== 'string' || typeof x.email !== 'string' ||
    typeof x.folderId !== 'string' || typeof x.encryptedRefreshToken !== 'string' ||
    typeof x.mediaSigningSecret !== 'string'
  ) return null
  return {
    connectionKey: x.connectionKey, googleUserId: x.googleUserId, email: x.email,
    displayName: typeof x.displayName === 'string' ? x.displayName : '',
    folderId: x.folderId, encryptedRefreshToken: x.encryptedRefreshToken,
    mediaSigningSecret: x.mediaSigningSecret, enabledForWrites: x.enabledForWrites !== false,
    connectedAt: typeof x.connectedAt === 'string' ? x.connectedAt : new Date(0).toISOString(),
    lastUsedAt: typeof x.lastUsedAt === 'string' ? x.lastUsedAt : null,
    lastError: typeof x.lastError === 'string' ? x.lastError.slice(0, 300) : null,
    quotaLimitBytes: typeof x.quotaLimitBytes === 'number' ? x.quotaLimitBytes : null,
    quotaUsedBytes: typeof x.quotaUsedBytes === 'number' ? x.quotaUsedBytes : null,
    quotaCheckedAt: typeof x.quotaCheckedAt === 'string' ? x.quotaCheckedAt : null,
  }
}

async function readConnection(key: string): Promise<DriveConnection | null> {
  const { data, error } = await supabase.from('settings_versions')
    .select('version_data').eq('section', sectionFor(key))
    .order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error(`Could not read Google Drive settings: ${error.message}`)
  return parseConnection(data?.version_data)
}

async function saveConnection(connection: DriveConnection): Promise<void> {
  const section = sectionFor(connection.connectionKey)
  const payload = { version_data: connection, notes: 'Muxamil Google Drive storage connection' }
  // Update before inserting so a failed insert never deletes the last valid token.
  const updated = await supabase.from('settings_versions').update(payload).eq('section', section).select('id')
  if (updated.error) throw new Error(`Could not save Google Drive settings: ${updated.error.message}`)
  if (updated.data?.length) return
  const inserted = await supabase.from('settings_versions').insert({ section, ...payload })
  if (inserted.error) throw new Error(`Could not save Google Drive settings: ${inserted.error.message}`)
}

async function listConnections(): Promise<DriveConnection[]> {
  const { data, error } = await supabase.from('settings_versions')
    .select('section,version_data').like('section', `${PREFIX}%`)
    .order('created_at', { ascending: false }).limit(500)
  if (error) throw new Error(`Could not list Google Drive accounts: ${error.message}`)
  const unique = new Map<string, DriveConnection>()
  for (const row of data ?? []) {
    const connection = parseConnection(row.version_data)
    if (connection && !unique.has(connection.connectionKey)) unique.set(connection.connectionKey, connection)
  }
  return [...unique.values()]
}

async function googleJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: 'no-store' })
  const text = await response.text()
  let parsed: unknown = null
  try { parsed = text ? JSON.parse(text) : null } catch { parsed = null }
  if (!response.ok) {
    const message = parsed && typeof parsed === 'object' && 'error' in parsed
      ? typeof (parsed as { error?: unknown }).error === 'string'
        ? (parsed as { error: string }).error
        : typeof (parsed as { error?: { message?: unknown } }).error?.message === 'string'
          ? (parsed as { error: { message: string } }).error.message
          : ''
      : ''
    throw new Error(`Google Drive request failed (${response.status})${message ? `: ${message.slice(0, 160)}` : '.'}`)
  }
  return (parsed ?? {}) as T
}

async function getAccessToken(connection: DriveConnection): Promise<string> {
  const cached = tokenCache.get(connection.connectionKey)
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token
  const config = getGoogleDriveOAuthConfig()
  if (!config) throw new Error('Google Drive OAuth is not configured.')
  const form = new URLSearchParams({
    client_id: config.clientId, client_secret: config.clientSecret,
    refresh_token: decryptToken(connection.encryptedRefreshToken), grant_type: 'refresh_token',
  })
  const result = await googleJson<TokenResponse>(TOKEN_API, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form,
  })
  if (!result.access_token) throw new Error(result.error_description || result.error || 'Google did not issue an access token.')
  tokenCache.set(connection.connectionKey, {
    token: result.access_token, expiresAt: Date.now() + Math.max(60, result.expires_in ?? 3600) * 1000,
  })
  return result.access_token
}

function byteCount(value: string | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null
  const result = Number(value)
  return Number.isSafeInteger(result) ? result : null
}

async function readAbout(accessToken: string): Promise<DriveAbout> {
  const fields = new URLSearchParams({ fields: 'user(displayName,emailAddress),storageQuota(limit,usage,usageInDrive)' })
  return googleJson<DriveAbout>(`${API}/about?${fields}`, { headers: { Authorization: `Bearer ${accessToken}` } })
}

async function updateQuota(connection: DriveConnection): Promise<DriveConnection> {
  const about = await readAbout(await getAccessToken(connection))
  const next: DriveConnection = {
    ...connection,
    displayName: about.user?.displayName || connection.displayName,
    email: about.user?.emailAddress || connection.email,
    quotaLimitBytes: byteCount(about.storageQuota?.limit),
    quotaUsedBytes: byteCount(about.storageQuota?.usage),
    quotaCheckedAt: new Date().toISOString(),
    lastError: null,
  }
  await saveConnection(next)
  return next
}

async function ensureFolder(accessToken: string): Promise<string> {
  const query = new URLSearchParams({
    q: "name='Muxamil.co Media' and mimeType='application/vnd.google-apps.folder' and trashed=false",
    pageSize: '10', fields: 'files(id,name)',
  })
  const found = await googleJson<{ files?: DriveFile[] }>(`${API}/files?${query}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  const existing = found.files?.find((file) => typeof file.id === 'string')?.id
  if (existing) return existing
  const created = await googleJson<DriveFile>(`${API}/files?fields=id,name`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: 'application/vnd.google-apps.folder' }),
  })
  if (!created.id) throw new Error('Google Drive did not create the Muxamil media folder.')
  return created.id
}

export async function registerGoogleDriveAccount(input: { accessToken: string; refreshToken?: string }): Promise<{ email: string; connectionKey: string }> {
  const user = await googleJson<DriveUserInfo>(USER_INFO_API, {
    headers: { Authorization: `Bearer ${input.accessToken}` },
  })
  if (!user.sub || !user.email || user.email_verified === false) throw new Error('Google did not return a verified account email.')
  const connectionKey = createHash('sha256').update(user.sub).digest('hex').slice(0, 24)
  const previous = await readConnection(connectionKey)
  const refreshToken = input.refreshToken || (previous ? decryptToken(previous.encryptedRefreshToken) : '')
  if (!refreshToken) throw new Error('Google did not provide a refresh token. Retry connecting and approve offline access.')

  const [about, folderId] = await Promise.all([
    readAbout(input.accessToken),
    previous?.folderId ? Promise.resolve(previous.folderId) : ensureFolder(input.accessToken),
  ])
  const connection: DriveConnection = {
    connectionKey, googleUserId: user.sub,
    email: about.user?.emailAddress || user.email,
    displayName: about.user?.displayName || user.name || user.email,
    folderId, encryptedRefreshToken: encryptToken(refreshToken),
    mediaSigningSecret: previous?.mediaSigningSecret || randomBytes(32).toString('base64url'),
    enabledForWrites: previous?.enabledForWrites ?? true,
    connectedAt: previous?.connectedAt || new Date().toISOString(),
    lastUsedAt: previous?.lastUsedAt ?? null, lastError: null,
    quotaLimitBytes: byteCount(about.storageQuota?.limit),
    quotaUsedBytes: byteCount(about.storageQuota?.usage),
    quotaCheckedAt: new Date().toISOString(),
  }
  await saveConnection(connection)
  tokenCache.set(connectionKey, { token: input.accessToken, expiresAt: Date.now() + 45 * 60 * 1000 })
  return { email: connection.email, connectionKey }
}

export async function getGoogleDriveStorageStatus(forceRefresh = false): Promise<{
  configured: boolean
  accounts: Array<{
    connectionKey: string; email: string; displayName: string; enabledForWrites: boolean
    quotaLimitBytes: number | null; quotaUsedBytes: number | null; freeBytes: number | null
    quotaCheckedAt: string | null; lastError: string | null
  }>
  totalFreeBytes: number
  activeAccounts: number
}> {
  const records = await listConnections()
  const accounts = await Promise.all(records.map(async (record) => {
    let current = record
    const stale = !current.quotaCheckedAt || Date.now() - new Date(current.quotaCheckedAt).getTime() > QUOTA_REFRESH_MS
    if (getGoogleDriveOAuthConfig() && (forceRefresh || stale)) {
      try {
        current = await updateQuota(current)
      } catch (error) {
        current = { ...current, lastError: error instanceof Error ? error.message.slice(0, 300) : 'Google Drive is unavailable.' }
        await saveConnection(current).catch(() => undefined)
      }
    }
    const freeBytes = current.quotaLimitBytes !== null && current.quotaUsedBytes !== null
      ? Math.max(0, current.quotaLimitBytes - current.quotaUsedBytes) : null
    return {
      connectionKey: current.connectionKey, email: current.email, displayName: current.displayName,
      enabledForWrites: current.enabledForWrites, quotaLimitBytes: current.quotaLimitBytes,
      quotaUsedBytes: current.quotaUsedBytes, freeBytes, quotaCheckedAt: current.quotaCheckedAt,
      lastError: current.lastError,
    }
  }))
  return {
    configured: !!getGoogleDriveOAuthConfig(),
    accounts,
    totalFreeBytes: accounts.reduce((sum, account) => sum + (account.freeBytes ?? 0), 0),
    activeAccounts: accounts.filter((account) => account.enabledForWrites).length,
  }
}

export async function setGoogleDriveAccountWrites(key: string, enabledForWrites: boolean): Promise<void> {
  const connection = await readConnection(key)
  if (!connection) throw new Error('Google Drive account was not found.')
  await saveConnection({ ...connection, enabledForWrites, lastError: null })
}

function mediaSignature(connection: DriveConnection, fileId: string): string {
  return createHmac('sha256', Buffer.from(connection.mediaSigningSecret, 'base64url'))
    .update(`muxamil-drive-media:v1:${connection.connectionKey}:${fileId}`).digest('base64url')
}

/**
 * Resolve permanent media links to the canonical site origin. Attachment
 * schemas require absolute HTTP(S) URLs; relative paths are not valid when
 * persisted in post/community records. Prefer the public site URL, then the
 * OAuth callback origin (same app host), then Vercel's production hostname.
 */
function getPublicMediaOrigin(): string {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL?.trim(),
    process.env.GOOGLE_DRIVE_REDIRECT_URI?.trim(),
  ]

  for (const candidate of candidates) {
    if (!candidate) continue
    try {
      const parsed = new URL(candidate)
      if (
        parsed.protocol === 'https:' ||
        (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname))
      ) return parsed.origin
    } catch {
      // Try the next trusted, server-configured origin.
    }
  }

  const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim()
  if (productionHost) {
    try {
      const parsed = new URL(
        /^[a-z][a-z0-9+.-]*:\/\//i.test(productionHost) ? productionHost : `https://${productionHost}`
      )
      if (parsed.protocol === 'https:') return parsed.origin
    } catch {
      // Fall through to the configured app's stable production alias.
    }
  }

  if (process.env.NODE_ENV !== 'production') return 'http://localhost:3000'
  return 'https://muxamil-co.vercel.app'
}

export function buildGoogleDriveMediaUrl(connection: DriveConnection, fileId: string): string {
  const path = `/api/media/drive/${encodeURIComponent(connection.connectionKey)}/${encodeURIComponent(fileId)}?sig=${encodeURIComponent(mediaSignature(connection, fileId))}`
  return new URL(path, getPublicMediaOrigin()).toString()
}

export async function verifyGoogleDriveMediaSignature(key: string, fileId: string, provided: string | null): Promise<boolean> {
  if (!provided || provided.length > 128) return false
  const connection = await readConnection(key).catch(() => null)
  if (!connection) return false
  try {
    const expected = Buffer.from(mediaSignature(connection, fileId))
    const actual = Buffer.from(provided)
    return expected.length === actual.length && timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

async function uploadToDrive(
  connection: DriveConnection,
  input: { data: Buffer; fileName: string; mimeType: string; bucket: string; logicalPath: string },
): Promise<string> {
  const token = await getAccessToken(connection)
  const metadata = {
    name: input.fileName.slice(0, 180), mimeType: input.mimeType, parents: [connection.folderId],
    appProperties: { muxamilBucket: input.bucket.slice(0, 100), muxamilPath: input.logicalPath.slice(0, 200) },
  }
  const start = await fetch(`${UPLOAD_API}?uploadType=resumable&fields=id,name,size,mimeType`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': input.mimeType, 'X-Upload-Content-Length': String(input.data.byteLength),
    },
    body: JSON.stringify(metadata), cache: 'no-store',
  })
  if (!start.ok) throw new Error(`Google Drive upload session failed (${start.status}).`)
  const location = start.headers.get('location')
  if (!location || !location.startsWith('https://www.googleapis.com/')) throw new Error('Google Drive did not return a valid resumable upload URL.')

  const uploaded = await fetch(location, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': input.mimeType, 'Content-Length': String(input.data.byteLength) },
    body: new Uint8Array(input.data) as unknown as BodyInit, cache: 'no-store',
  })
  const raw = await uploaded.text()
  let result: DriveFile = {}
  try { result = raw ? JSON.parse(raw) as DriveFile : {} } catch { result = {} }
  if (!uploaded.ok || !result.id) throw new Error(`Google Drive media upload failed (${uploaded.status}).`)

  await saveConnection({
    ...connection, lastUsedAt: new Date().toISOString(), lastError: null,
    quotaUsedBytes: connection.quotaUsedBytes === null ? null : connection.quotaUsedBytes + input.data.byteLength,
    quotaCheckedAt: new Date().toISOString(),
  })
  return buildGoogleDriveMediaUrl(connection, result.id)
}

/** Null means use the existing Supabase bucket; this function never deletes old objects. */
export async function uploadPublicFileToGoogleDrive(input: { bucket: string; path: string; data: Buffer; contentType: string }): Promise<string | null> {
  let accounts: DriveConnection[]
  try {
    accounts = (await listConnections()).filter((account) => account.enabledForWrites)
  } catch {
    console.warn('[mux-drive] Could not read storage connections; using current storage fallback.')
    return null
  }
  if (accounts.length === 0 || !getGoogleDriveOAuthConfig()) return null

  const candidates: DriveConnection[] = []
  for (const original of accounts) {
    let account = original
    const stale = !account.quotaCheckedAt || Date.now() - new Date(account.quotaCheckedAt).getTime() > QUOTA_REFRESH_MS
    try {
      if (stale) account = await updateQuota(account)
      const free = account.quotaLimitBytes !== null && account.quotaUsedBytes !== null
        ? Math.max(0, account.quotaLimitBytes - account.quotaUsedBytes) : null
      if (free !== null && free < Math.max(MIN_FREE_BYTES, input.data.byteLength + 32 * 1024 * 1024)) continue
      candidates.push(account)
    } catch {
      console.warn('[mux-drive] One Google account is unavailable; checking the next account.')
    }
  }
  candidates.sort((a, b) => {
    const af = a.quotaLimitBytes !== null && a.quotaUsedBytes !== null ? a.quotaLimitBytes - a.quotaUsedBytes : Number.MAX_SAFE_INTEGER
    const bf = b.quotaLimitBytes !== null && b.quotaUsedBytes !== null ? b.quotaLimitBytes - b.quotaUsedBytes : Number.MAX_SAFE_INTEGER
    return bf - af
  })

  for (const account of candidates) {
    try {
      return await uploadToDrive(account, {
        data: input.data, fileName: input.path.split('/').pop() || 'muxamil-file',
        mimeType: input.contentType, bucket: input.bucket, logicalPath: input.path,
      })
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 300) : 'Google Drive upload failed.'
      await saveConnection({ ...account, lastError: message }).catch(() => undefined)
      console.warn('[mux-drive] Upload failed; trying another Google account or existing storage.')
    }
  }
  return null
}

/** Shared public-media adapter for endpoints that upload directly instead of using /api/upload. */
export async function storePublicMedia(bucket: string, path: string, data: Buffer, contentType: string): Promise<string> {
  const driveUrl = await uploadPublicFileToGoogleDrive({ bucket, path, data, contentType })
  if (driveUrl) return driveUrl
  await storageUpload(bucket, path, data, contentType)
  return storagePublicUrl(bucket, path)
}
export async function fetchGoogleDriveMedia(key: string, fileId: string, range: string | null): Promise<Response> {
  const connection = await readConnection(key)
  if (!connection) throw new Error('Media is unavailable.')
  const headers = new Headers({ Authorization: `Bearer ${await getAccessToken(connection)}` })
  if (range && /^bytes=\d*-\d*(,\d*-\d*)*$/.test(range)) headers.set('Range', range)
  return fetch(`${API}/files/${encodeURIComponent(fileId)}?alt=media`, { headers, cache: 'no-store' })
}
