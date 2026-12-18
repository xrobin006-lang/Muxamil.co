'use client'

/**
 * PWA installation controller (spec §27–§31) — ONE per browser.
 *
 * A single module-level machine captures beforeinstallprompt/appinstalled and
 * publishes a snapshot through subscribe(). Every consumer (Dashboard card,
 * Settings row) reads the same state — no duplicate listeners, no lost
 * events, no accidental double prompt(), regardless of how often views
 * remount.
 *
 * States exposed (spec §28):
 *   unavailable   — no native prompt (yet); platform hints say what to show
 *   available     — beforeinstallprompt captured; button opens the NATIVE prompt
 *   prompting     — native prompt is open (button disabled)
 *   accepted      — user accepted (install follows; installed state confirms)
 *   dismissed     — user cancelled; stays on the Dashboard, can retry later
 *   installed     — standalone display-mode / navigator.standalone / appinstalled
 *
 * In-app browsers (WhatsApp/Facebook/Instagram) are detected and reported as
 * a variant of `unavailable` with honest guidance — never a fake button.
 */

export type InstallPlatform =
  | 'ios-safari'        // needs Share → Add to Home Screen
  | 'in-app-browser'    // WhatsApp/Facebook/etc — must open in a real browser
  | 'desktop-browser'   // may offer the menu-based install
  | 'standard'          // Chromium with full support (current state decides)

export type InstallState = {
  status: 'unavailable' | 'available' | 'prompting' | 'accepted' | 'dismissed' | 'installed'
  platform: InstallPlatform
  /** True when display-mode is standalone (running as the installed app). */
  isInstalled: boolean
  /** Set once per session after an actual appinstalled event. */
  installedJustNow: boolean
  /** Human explanation for `unavailable` — honest, platform-specific. */
  unavailableReason: string | null
}

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

type PwaWindow = Window & {
  __muxamilDeferredInstallPrompt?: BeforeInstallPromptEvent | null
}

type InstallNavigator = Navigator & {
  install?: () => Promise<void>
}

// ---------------------------------------------------------------------------
// Platform detection (computed once, lazily — SSR-safe defaults)
// ---------------------------------------------------------------------------

function detectPlatform(): InstallPlatform {
  if (typeof window === 'undefined') return 'standard'
  const ua = window.navigator.userAgent || ''
  const isIOSDevice = /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document)
  if (isIOSDevice) {
    // All iOS browsers use WebKit; only Safari offers full Add-to-Home-Screen
    // fidelity. Non-Safari iOS browsers and embedded views get the honest
    // open-in-browser guidance instead of a dead button.
    const inAppOnIOS = /FBAN|FBAV|Instagram|Line\/|Snapchat|Twitter|Tiktok/i.test(ua)
    const isSafariLike = /Safari/.test(ua) && !/Chrome|Chromium|Edg|OPR|FBAN|FBAV|Instagram|MicroMessenger/i.test(ua)
    return inAppOnIOS ? 'in-app-browser' : isSafariLike ? 'ios-safari' : 'in-app-browser'
  }
  if (/FBAN|FBAV|Instagram|Line\/|Snapchat|Twitter|Tiktok|WhatsApp|MicroMessenger/i.test(ua)) return 'in-app-browser'
  if (/Android|Mobile/.test(ua) || /Chrome|Chromium|Edg\//.test(ua)) return 'standard'
  return 'desktop-browser'
}

const UNAVAILABLE_REASON: Record<InstallPlatform, string> = {
  'ios-safari':
    'On iPhone/iPad, use Safari’s Share button → “Add to Home Screen” to install Muxamil.co.',
  'in-app-browser':
    'This in-app browser can’t install apps. Open this page in Chrome/Safari (⋮ menu → “Open in browser”) and install from there.',
  'desktop-browser':
    'Your browser hasn’t offered installation yet. Use the browser menu → “Install app” / “Add to Home screen”, or revisit in Chrome or Edge.',
  standard:
    'Installation isn’t available right now. Refresh the page or try again later — the button activates automatically when your browser allows it.',
}

// ---------------------------------------------------------------------------
// The singleton controller
// ---------------------------------------------------------------------------

let deferred: BeforeInstallPromptEvent | null = null
let state: InstallState = {
  status: 'unavailable',
  platform: 'standard',
  isInstalled: false,
  installedJustNow: false,
  unavailableReason: null,
}
const listeners = new Set<() => void>()
let booted = false

function snapshot(): InstallState {
  return { ...state }
}

function publish() {
  for (const fn of listeners) fn()
}

function computeStatus(): void {
  const platform = detectPlatform()
  const standalone =
    (typeof window !== 'undefined' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    (typeof navigator !== 'undefined' &&
      (navigator as unknown as { standalone?: boolean }).standalone === true)

  if (standalone) {
    state = { status: 'installed', platform, isInstalled: true, installedJustNow: state.installedJustNow, unavailableReason: null }
    return
  }
  if (deferred) {
    state = { status: 'available', platform, isInstalled: false, installedJustNow: state.installedJustNow, unavailableReason: null }
    return
  }
  // After a dismissed attempt the event is consumed; the platform hint keeps
  // the UI honest until the browser re-offers (often next visit).
  const keep = state.status === 'dismissed' || state.status === 'accepted'
  state = {
    status: keep && state.status === 'dismissed' ? 'dismissed' : 'unavailable',
    platform,
    isInstalled: false,
    installedJustNow: state.installedJustNow,
    unavailableReason: UNAVAILABLE_REASON[platform],
  }
}

function boot(): void {
  if (booted || typeof window === 'undefined') return
  booted = true
  const host = window as PwaWindow

  // The root-layout beforeInteractive bridge captures the event before React
  // hydration. Adopt it now if it fired before this module was initialized.
  const adoptCapturedPrompt = () => {
    const captured = host.__muxamilDeferredInstallPrompt
    if (captured && captured !== deferred) {
      deferred = captured
      computeStatus()
      publish()
    }
  }
  adoptCapturedPrompt()
  window.addEventListener('muxamil:beforeinstallprompt', adoptCapturedPrompt)

  // Keep this direct listener as a fallback for later browser re-offers.
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // we surface our own button at a user-chosen moment
    deferred = e as BeforeInstallPromptEvent
    host.__muxamilDeferredInstallPrompt = deferred
    computeStatus()
    publish()
  })
  window.addEventListener('appinstalled', () => {
    deferred = null
    host.__muxamilDeferredInstallPrompt = null
    state = {
      status: 'installed',
      platform: detectPlatform(),
      isInstalled: true,
      installedJustNow: true,
      unavailableReason: null,
    }
    publish()
  })
  // A stale dismissed state should not survive a fresh eligibility.
  window.addEventListener('online', () => {
    computeStatus()
    publish()
  })
  computeStatus()
}

/** Subscribe to install state. Returns an unsubscribe function. */
export function subscribeInstall(listener: () => void): () => void {
  boot()
  listeners.add(listener)
  listener()
  return () => {
    listeners.delete(listener)
  }
}

/** Current snapshot (also boots the controller on first call). */
export function getInstallState(): InstallState {
  boot()
  return snapshot()
}

/**
 * Open the NATIVE install prompt. Must be called from a user interaction.
 * Resolves with the outcome; 'unavailable' when no deferred event exists.
 */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  boot()

  // Legacy Chromium path. Call prompt() synchronously from the button action.
  if (deferred) {
    const ev = deferred
    state = { ...state, status: 'prompting' }
    publish()
    try {
      await ev.prompt()
      const choice = await ev.userChoice
      deferred = null // one-shot per event
      ;(window as PwaWindow).__muxamilDeferredInstallPrompt = null
      state = {
        ...state,
        status: choice.outcome === 'accepted' ? 'accepted' : 'dismissed',
      }
      publish()
      return choice.outcome
    } catch {
      deferred = null
      ;(window as PwaWindow).__muxamilDeferredInstallPrompt = null
      computeStatus()
      publish()
      return 'unavailable'
    }
  }

  // Newer Web Install API. This call must happen directly in the click task,
  // before any await, or the browser's transient user activation is lost.
  const install = (navigator as InstallNavigator).install
  if (typeof install !== 'function') return 'unavailable'

  state = { ...state, status: 'prompting' }
  publish()
  try {
    await install.call(navigator)
    state = { ...state, status: 'accepted' }
    publish()
    return 'accepted'
  } catch (error) {
    const name =
      error && typeof error === 'object' && 'name' in error
        ? String((error as { name?: unknown }).name)
        : ''
    const dismissed = name === 'AbortError' || name === 'NotAllowedError'
    state = {
      ...state,
      status: dismissed ? 'dismissed' : 'unavailable',
      unavailableReason: dismissed ? null : state.unavailableReason,
    }
    publish()
    return dismissed ? 'dismissed' : 'unavailable'
  }
}
