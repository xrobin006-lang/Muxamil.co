import { createHmac } from 'node:crypto'

/**
 * Derive a dedicated signing key for short-lived realtime socket tickets.
 * Domain separation means a realtime ticket cannot be used as an app session
 * cookie even though both are rooted in the server-only SESSION_SECRET.
 */
export function deriveRealtimeTokenKey(secret: string): Uint8Array {
  return createHmac('sha256', secret)
    .update('muxamil:realtime:socket-token:v1', 'utf8')
    .digest()
}
