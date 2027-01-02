'use client'

import { useEffect, useState } from 'react'
import { BookOpen, Megaphone, PlayCircle, ChevronDown, ChevronUp, Smartphone, Newspaper, BriefcaseBusiness, ShoppingBag, UserRound, Upload, LayoutGrid } from 'lucide-react'
import { apiGet } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { PostVideoEmbed, isSupportedPostVideo } from './post-video-embed'
import { FormattedText } from './formatted-text'
import { useSocketEvent } from '@/hooks/use-realtime'

type Tutorial = { id: string; title: string; description: string; video_url: string; icon: string }
type BeforeInstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }> }
type Status = { id: string; title: string; content: string; media_url: string | null; link_url: string | null; created_at: string }

export function FeaturePanels() {
  const [tutorials, setTutorials] = useState<Tutorial[]>([])
  const [statuses, setStatuses] = useState<Status[]>([])
  const [openTutorial, setOpenTutorial] = useState<string | null>(null)
  const [openStatus, setOpenStatus] = useState<string | null>(null)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState(false)
  const [showInstallHelp, setShowInstallHelp] = useState(false)
  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
    setIsInstalled(standalone)
    const onPrompt = (event: Event) => { event.preventDefault(); setInstallPrompt(event as BeforeInstallPromptEvent) }
    const onInstalled = () => { setIsInstalled(true); setInstallPrompt(null) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])
  const install = async () => { if (!installPrompt) { setShowInstallHelp(true); return }; try { await installPrompt.prompt(); const choice = await installPrompt.userChoice; if (choice.outcome === 'accepted') setInstallPrompt(null) } catch { setShowInstallHelp(true) } }

  useEffect(() => {
    let live = true
    const load = () => Promise.all([
      apiGet<{ items: Tutorial[] }>('/api/feature-content?kind=tutorials'),
      apiGet<{ items: Status[] }>('/api/feature-content?kind=statuses'),
    ]).then(([t, s]) => { if (live) { setTutorials(t.items ?? []); setStatuses(s.items ?? []) } }).catch(() => {})
    void load()
    return () => { live = false }
  }, [])
  useSocketEvent('feature-content:changed', () => {
    Promise.all([
      apiGet<{ items: Tutorial[] }>('/api/feature-content?kind=tutorials'),
      apiGet<{ items: Status[] }>('/api/feature-content?kind=statuses'),
    ]).then(([t, s]) => { setTutorials(t.items ?? []); setStatuses(s.items ?? []) }).catch(() => {})
  })
  if (!tutorials.length && !statuses.length && isInstalled) return null
  return (
    <div className="space-y-4">
      {!isInstalled && <div className="flex items-center justify-between gap-3 rounded-xl border bg-card px-3 py-2.5"><div className="flex min-w-0 items-center gap-2"><Smartphone className="h-4 w-4 shrink-0 text-primary"/><div className="min-w-0"><p className="text-sm font-medium">Add Muxamil.co to Home Screen</p><p className="text-xs text-muted-foreground">Quick access like an app</p></div></div><Button size="sm" variant="outline" onClick={install}>Install</Button></div>}
      {showInstallHelp && <div className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">Open your browser menu and choose <strong className="text-foreground">Add to Home screen</strong> or <strong className="text-foreground">Install app</strong>. On iPhone, tap Share, then Add to Home Screen.<button type="button" className="ml-2 font-semibold text-primary" onClick={() => setShowInstallHelp(false)}>Close</button></div>}
      {statuses.length > 0 && <section className="space-y-2" aria-label="Admin status updates">
        <div className="flex items-center gap-2 px-1"><Megaphone className="h-4 w-4 text-primary"/><h2 className="text-sm font-semibold">Latest Updates</h2><span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">Active</span></div>
        <div className="grid gap-2 sm:grid-cols-2">{statuses.slice(0, 4).map(item => <article key={item.id} className="rounded-xl border bg-card p-3">
          <button type="button" className="flex w-full items-start justify-between gap-3 text-left" onClick={() => setOpenStatus(openStatus === item.id ? null : item.id)} aria-expanded={openStatus === item.id}>
            <span className="min-w-0"><span className="block text-sm font-semibold"><FormattedText text={item.title} inline /></span><span className="mt-1 block text-xs text-muted-foreground line-clamp-2"><FormattedText text={item.content} inline /></span></span>{openStatus === item.id ? <ChevronUp className="h-4 w-4 shrink-0"/> : <ChevronDown className="h-4 w-4 shrink-0"/>}
          </button>
          {openStatus === item.id && <div className="mt-3 space-y-2 border-t pt-3"><div className="text-sm"><FormattedText text={item.content} /></div>{item.media_url && (isSupportedPostVideo(item.media_url) ? <PostVideoEmbed url={item.media_url}/> : <img src={item.media_url} alt="Status update" loading="lazy" className="max-h-64 w-full rounded-lg object-cover"/>)}{item.link_url && <a className="text-xs font-semibold text-primary hover:underline" href={item.link_url} target="_blank" rel="noopener noreferrer">Open related link ↗</a>}</div>}
        </article>)}</div>
      </section>}
      {tutorials.length > 0 && <section className="space-y-2" aria-label="Website feature tutorials">
        <div className="flex items-center justify-between gap-2 px-1"><div className="flex items-center gap-2"><BookOpen className="h-4 w-4 text-primary"/><h2 className="text-sm font-semibold">Website Features Tutorials</h2></div><span className="text-[11px] text-muted-foreground">Learn how to use Muxamil.co</span></div>
        <div className="grid gap-2 sm:grid-cols-2">{tutorials.map(item => { const Icon = ({ newspaper: Newspaper, briefcase: BriefcaseBusiness, 'shopping-bag': ShoppingBag, user: UserRound, upload: Upload, grid: LayoutGrid } as Record<string, typeof PlayCircle>)[item.icon] ?? PlayCircle; return <article key={item.id} className="overflow-hidden rounded-xl border bg-card">
          <button type="button" onClick={() => setOpenTutorial(openTutorial === item.id ? null : item.id)} aria-expanded={openTutorial === item.id} className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted/40">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5"/></span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold"><FormattedText text={item.title} inline /></span><span className="mt-0.5 block text-xs text-muted-foreground line-clamp-1"><FormattedText text={item.description || 'Watch this quick feature guide.'} inline /></span></span><span className="text-xs font-semibold text-primary">{openTutorial === item.id ? 'Close' : 'Watch'}</span>
          </button>
          {openTutorial === item.id && <div className="border-t p-2"><PostVideoEmbed url={item.video_url}/></div>}
        </article> })}</div>
      </section>}
    </div>
  )
}
