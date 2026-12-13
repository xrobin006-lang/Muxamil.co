/**
 * Shared YouTube playback error taxonomy (spec §9.1) — used by the premium
 * player component AND the unit tests (a 'use client' component cannot be
 * imported by node test runners).
 *
 * Codes from the official IFrame Player API onError documentation
 * (developers.google.com/youtube/iframe_api_reference), including 153:
 * "The request does not include the HTTP Referer header or equivalent API
 * Client identification" — remedied by Referrer-Policy
 * strict-origin-when-cross-origin (set app-wide and on every embed).
 */

export type PlayerErrorKind =
  | { kind: 'invalid-video'; message: string; retryable: false }
  | { kind: 'removed'; message: string; retryable: false }
  | { kind: 'embed-restricted'; message: string; retryable: false }
  | { kind: 'referrer'; message: string; retryable: false }
  | { kind: 'html5'; message: string; retryable: true }
  | { kind: 'network'; message: string; retryable: true }
  | { kind: 'processing'; message: string; retryable: true }
  | { kind: 'hosting'; message: string; retryable: true }

export function ytErrorKind(code: number): PlayerErrorKind {
  switch (code) {
    case 2:
      return { kind: 'invalid-video', message: 'This video reference is invalid (malformed video ID).', retryable: false }
    case 5:
      return { kind: 'html5', message: 'This video cannot play in the browser’s HTML5 player. Retry once — if it persists, try another browser.', retryable: true }
    case 100:
      return { kind: 'removed', message: 'This video has been removed or made private on YouTube.', retryable: false }
    case 101:
    case 150:
      return { kind: 'embed-restricted', message: 'The video’s owner does not allow embedded playback.', retryable: false }
    case 153:
      return { kind: 'referrer', message: 'Playback blocked: the request is missing the page identity header. Reload the page — if it persists, open this tutorial in a regular browser tab.', retryable: false }
    default:
      return { kind: 'network', message: 'A temporary playback error occurred. Retry in a moment.', retryable: true }
  }
}
