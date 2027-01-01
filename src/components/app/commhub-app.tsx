'use client'

const VideoPlaybackCoordinator = dynamic(() => import('./components/video-playback-coordinator').then((module) => module.VideoPlaybackCoordinator), { ssr: false })
import { useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { apiGet, apiJson, ApiError } from '@/lib/api-client'
import { useAppStore, defaultViewFor } from '@/stores/app-store'
import { useRealtime } from '@/hooks/use-realtime'
import { useServiceWorker } from '@/hooks/use-service-worker'
import type { PostDTO, SessionUser } from '@/lib/types'
const AuthView = dynamic(() => import('./auth-view'), { loading: () => <AppChunkLoading /> })
import LandingView from './landing-view'
import BlockedScreen from './blocked-screen'
import MaintenanceScreen from './maintenance-screen'
const AppShell = dynamic(() => import('./app-shell'), { loading: () => <AppChunkLoading /> })
const PostCard = dynamic(() => import('./components/post-card').then((module) => module.PostCard), { loading: () => <AppChunkLoading /> })
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'

function AppChunkLoading() {
  return (
    <main
      role="status"
      aria-live="polite"
      aria-label="Loading application"
      className="flex min-h-[60vh] items-center justify-center bg-background px-4"
    >
      <div className="w-full max-w-md space-y-4">
        <span className="sr-only">Loading...</span>
        <div className="mx-auto h-12 w-12 animate-pulse rounded-2xl bg-muted" />
        <div className="mx-auto h-5 w-36 animate-pulse rounded bg-muted" />
        <div className="mx-auto h-3 w-52 animate-pulse rounded bg-muted/70" />
      </div>
    </main>
  )
}

type MeResponse = {
  user: SessionUser | null
  unreadNotifications?: number
  unreadMessages?: number
  maintenance?: boolean
}

/** Allow only same-origin, root-relative post-auth destinations. */
function safeLocalReturnTo(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null
  try {
    const url = new URL(value, window.location.origin)
    if (url.origin !== window.location.origin) return null
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return null
  }
}

function readAuthLaunchIntent(): { mode: 'login' | 'register'; returnTo: string | null } | null {
  const params = new URLSearchParams(window.location.search)
  const mode = params.get('auth')
  if (mode !== 'login' && mode !== 'register') return null
  return { mode, returnTo: safeLocalReturnTo(params.get('returnTo')) }
}

/** Shape of a post id as produced by the platform (Supabase uuid). */
const POST_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default function CommHubApp() {
  const user = useAppStore((s) => s.user)
  const sessionLoading = useAppStore((s) => s.sessionLoading)
  const view = useAppStore((s) => s.view)
  const setUser = useAppStore((s) => s.setUser)
  const setSessionLoading = useAppStore((s) => s.setSessionLoading)
  const setUnreadNotifications = useAppStore((s) => s.setUnreadNotifications)
  const setUnreadMessages = useAppStore((s) => s.setUnreadMessages)
  const navigate = useAppStore((s) => s.navigate)
  const reset = useAppStore((s) => s.reset)
  /** Maintenance-mode flag from the session bootstrap (admins bypass it). */
  const [maintenance, setMaintenance] = useState(false)
  const [bootstrapError, setBootstrapError] = useState(false)
  /** Unauthenticated flow: landing page → focused auth step. */
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  /** Post opened via a shared /?post=<id> link (Share / Copy link). */
  const [sharedPost, setSharedPost] = useState<PostDTO | null>(null)
  const sharedHandled = useRef(false)

  useRealtime(user)

  // PWA service worker (sw.js — Web Push + safe offline). Registered here so
  // every entry path (landing → auth → app, and direct deep links) gets one
  // registration. Previously the hook existed but was never mounted anywhere,
  // which made the PWA non-installable — this closes that gap (spec §26/§32).
  useServiceWorker()

  // Bootstrap session on mount.
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const data = await apiGet<MeResponse>('/api/auth/me')
        if (cancelled) return
        setUser(data.user)
        setUnreadNotifications(data.unreadNotifications ?? 0)
        setUnreadMessages(data.unreadMessages ?? 0)
        setMaintenance(!!data.maintenance)

        // Work Hub uses Muxamil's existing account/session. If a Muxamil
        // session already exists, return directly to the requested Work Hub page.
        const authLaunch = readAuthLaunchIntent()
        if (data.user && authLaunch?.returnTo && !data.user.isBlocked) {
          window.location.replace(authLaunch.returnTo)
          return
        }
        if (data.user) {
          navigate(defaultViewFor(data.user))
        } else if (authLaunch) {
          setAuthMode(authLaunch.mode)
          setAuthOpen(true)
        }
      } catch (error) {
        if (!cancelled) {
          // A network/5xx failure while checking the session is not proof that
          // the person has signed out. Keep the landing/auth state distinct.
          setBootstrapError(!(error instanceof ApiError && error.status === 401))
        }
      } finally {
        if (!cancelled) setSessionLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }

  }, [])

  // Shared-post deep link: the Share / Copy-link actions produce /?post=<id>
  // URLs. Once the user is signed in (possibly after the landing → sign-in
  // flow), fetch the post once and open it in a dialog. Unpublished/deleted
  // posts 404 silently and the visitor simply lands on their default view.
  //
  // Learning Hub deep links (v1.3, spec §21): /?tutorial=<slug> opens the
  // tutorial watch view; /?view=website-features opens the library. These are
  // produced by "New tutorial published" notifications through the existing
  // deepLinkFor() mapping — no second notification system.
  useEffect(() => {
    if (!user || user.isBlocked || sharedHandled.current) return
    sharedHandled.current = true
    const params = new URLSearchParams(window.location.search)
    const id = params.get('post')?.trim() ?? ''
    // Clean the URL immediately so refreshes don't reopen the dialog.
    window.history.replaceState(null, '', window.location.pathname)
    if (POST_ID_RE.test(id)) {
      apiGet<{ post: PostDTO }>(`/api/posts/${id}`)
        .then((data) => {
          if (data.post) setSharedPost(data.post)
        })
        .catch(() => {
          /* not found / restricted — nothing to open */
        })
      return
    }
    const tutorialSlug = params.get('tutorial')?.trim() ?? ''
    if (/^[a-z0-9-]{2,80}$/.test(tutorialSlug)) {
      navigate({ name: 'website-features-video', slug: tutorialSlug })
      return
    }

    // Web Push notifications carry a small, allow-listed view key instead of
    // arbitrary client routes. Resolve it only after the shared Muxamil
    // session has loaded, and never send a member to an admin-only screen.
    const targetView = params.get('view')
    const conversationId = params.get('conversationId')?.slice(0, 120) ?? ''
    const orderId = params.get('orderId')?.slice(0, 120) ?? ''
    const messageUserId = params.get('userId') ?? ''
    const safeMessageUserId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageUserId) ? messageUserId : ''
    if (targetView === 'website-features') navigate({ name: 'website-features' })
    else if (targetView === 'notifications') navigate({ name: 'notifications' })
    else if (targetView === 'chat') navigate({ name: 'chat' })
    else if (targetView === 'dm') navigate({ name: 'dm', ...(conversationId ? { conversationId } : {}) })
    else if (targetView === 'my-community') navigate({ name: 'my-community' })
    else if (targetView === 'my-orders') navigate({ name: 'my-orders' })
    else if (targetView === 'checkout' && orderId) navigate({ name: 'checkout', orderId })
    else if (user.role === 'admin' && targetView === 'admin-messages') navigate({ name: 'admin-messages', ...(safeMessageUserId ? { userId: safeMessageUserId } : {}) })
    else if (user.role === 'admin' && targetView === 'admin-approvals') navigate({ name: 'admin-approvals' })
    else if (user.role === 'admin' && targetView === 'admin-store-orders') navigate({ name: 'admin-store', section: 'orders' })
    else if (user.role === 'admin' && targetView === 'admin-moderation') navigate({ name: 'admin-moderation' })
  }, [user, navigate])

  // Any in-app navigation closes the shared-post dialog (the user moved on).
  useEffect(() => {
    setSharedPost(null)
  }, [view])

  // If the user gets blocked mid-session, reflect it immediately. The same
  // poll picks up maintenance-mode flips without waiting for a reload.
  useEffect(() => {
    if (!user || user.role === 'admin') return
    const interval = setInterval(async () => {
      try {
        const data = await apiGet<MeResponse>('/api/auth/me')
        if (data.user?.isBlocked) setUser(data.user)
        setMaintenance(!!data.maintenance)
      } catch {
        /* ignore polling errors */
      }
    }, 60_000)
    return () => clearInterval(interval)
  }, [user, setUser])

  const handleLogout = async () => {
    try {
      await apiJson('/api/auth/logout', 'POST')
    } catch {
      /* best effort */
    }
    reset()
    setAuthOpen(false)
  }

  if (sessionLoading) return <BootSplash />

  // Session bootstrap outages should not be presented as a sign-out.
  if (!user && !authOpen && bootstrapError) {
    return (
      <main className="flex min-h-[70vh] items-center justify-center px-4 py-12">
        <section className="w-full max-w-md rounded-2xl border bg-card p-6 text-center shadow-sm sm:p-8">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-destructive/10 text-destructive">!</div>
          <h1 className="mt-4 text-xl font-bold">Unable to verify your session</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">The server is temporarily unavailable. Your account has not been signed out. Please retry when the connection is restored.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">Try again</button>
        </section>
      </main>
    )
  }

  // Logged out: show the landing page first; CTAs open the focused auth step.
  if (!user && !authOpen) {
    return (
      <LandingView
        onAuth={(mode) => {
          setAuthMode(mode)
          setAuthOpen(true)
        }}
      />
    )
  }

  if (!user) {
    return <AuthView key={authMode} initialMode={authMode} onBack={() => setAuthOpen(false)} />
  }

  if (user.isBlocked) return <BlockedScreen user={user} onLogout={handleLogout} />

  // Maintenance mode: admins keep full access, everyone else sees the gate.
  if (maintenance && user.role !== 'admin') {
    return <MaintenanceScreen onLogout={handleLogout} />
  }

  return (
    <>
      <VideoPlaybackCoordinator />
      <AppShell onLogout={handleLogout} />
      {/* Post opened via a shared /?post=<id> link — rendered with the exact
          same PostCard component used across the app, so it stays fully
          interactive (like, save, share, media, author link). */}
      <Dialog open={!!sharedPost} onOpenChange={(open) => !open && setSharedPost(null)}>
        <DialogContent
          aria-describedby={undefined}
          className="max-h-[85vh] max-w-2xl overflow-y-auto p-4 sm:p-6"
        >
          <DialogTitle className="sr-only">Shared post</DialogTitle>
          {sharedPost && (
            <PostCard
              post={sharedPost}
              onAuthorClick={(authorId) => {
                setSharedPost(null)
                navigate({ name: 'user', userId: authorId })
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

function BootSplash() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
        <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
        </svg>
      </div>
      <div className="flex flex-col items-center gap-2">
        <p className="text-lg font-semibold tracking-tight">Muxamil.co</p>
        <p className="text-sm text-muted-foreground">Your community home</p>
      </div>
      <div className="h-1 w-32 overflow-hidden rounded-full bg-muted">
        <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" />
      </div>
    </div>
  )
}
