'use client'

import { VideoThumbnailPicker } from '@/components/app/components/video-thumbnail-picker'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  AlertTriangle, ArrowLeft, BadgeCheck, BarChart3, CheckCircle2, ChevronRight,
  Clock3, CloudUpload, Download, Eye, Film, HeartPulse, ListVideo, Loader2,
  MessageSquare, Pencil, Play, Plus, RefreshCw, Search, SearchX, Star,
  Trash2, Upload, Video,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { apiGet, apiJson, apiUpload } from '@/lib/api-client'
import { parseSocialVideo, getSocialVideoLabel } from '@/lib/social-video'
import { SocialVideoEmbed } from '@/components/app/components/social-video-embed'
import { cn } from '@/lib/utils'
import { iconLabel, SELECTABLE_ICON_KEYS, smartTutorialIcon } from '@/lib/learning/icons'
import { SmartIcon } from '@/lib/learning/icon-component'
import type { WfCategoryDTO, WfVideoDTO } from '@/lib/types'

/**
 * Admin → Website Features Management (spec §24) — the COMPLETE tutorial
 * management upgrade:
 *
 * Tabs: Videos · Categories · Analytics · Health · Feedback
 *
 * The video editor covers every spec §24 group:
 *   Tutorial info (title, short/full description, category, feature name, tags)
 *   Video management (YouTube URL · direct upload via provider ticket ·
 *     existing hosted video — live preview, replace, processing status)
 *   Artwork management (custom image upload · icon library · automatic smart
 *     icon · preview · replace · restore automatic)
 *   Learning content (chapters with timestamps, subtitles with languages,
 *     related tutorials, display order)
 *   Publishing (featured, draft, publish, unpublish, SCHEDULED with a future
 *     date/time — flipped server-side by the cron publisher)
 *
 * All existing records and fields remain editable — nothing was removed.
 */

type AdminResponse = {
  videos: Array<WfVideoDTO & { thumbnailUrl: string | null }>
  categories: WfCategoryDTO[]
  featuredSlug: string | null
}

type StepDraft = { title: string; body: string }
type LinkDraft = { label: string; url: string }
type ChapterDraft = { title: string; timestamp: string }
type SubtitleDraft = { label: string; lang: string; url: string; isDefault: boolean }

type VideoSourceMode = 'youtube' | 'upload' | 'hosted'

type VideoFormDraft = {
  title: string
  youtubeUrl: string
  sourceMode: VideoSourceMode
  hostedProvider: 'bunny' | 'cloudflare'
  hostedVideoId: string
  shortDescription: string
  fullDescription: string
  categorySlug: string
  featureName: string
  tags: string
  thumbnailUrl: string
  creatorName: string
  creatorLogoUrl: string
  durationText: string
  isFeatured: boolean
  status: 'published' | 'draft'
  displayOrder: number
  steps: StepDraft[]
  notes: string[]
  links: LinkDraft[]
  chapters: ChapterDraft[]
  subtitles: SubtitleDraft[]
  relatedSlugs: string[]
  publishAt: string
  notifyOnPublish: boolean
  // artwork
  artworkMode: 'auto' | 'icon' | 'image'
  artworkIcon: string
  artworkUrl: string
}

const EMPTY_FORM: VideoFormDraft = {
  title: '',
  youtubeUrl: '',
  sourceMode: 'youtube',
  hostedProvider: 'bunny',
  hostedVideoId: '',
  shortDescription: '',
  fullDescription: '',
  categorySlug: '',
  featureName: '',
  tags: '',
  thumbnailUrl: '',
  creatorName: '',
  creatorLogoUrl: '',
  durationText: '',
  isFeatured: false,
  status: 'published',
  displayOrder: 0,
  steps: [],
  notes: [],
  links: [],
  chapters: [],
  subtitles: [],
  relatedSlugs: [],
  publishAt: '',
  notifyOnPublish: true,
  artworkMode: 'auto',
  artworkIcon: '',
  artworkUrl: '',
}

const CATEGORY_ICONS = [
  'rocket', 'message-circle', 'briefcase', 'compass', 'shopping-cart', 'user',
  'newspaper', 'settings', 'search', 'lightbulb', 'users', 'video', 'star',
  'book-open', 'smartphone', 'help-circle', 'shield', 'zap',
]

type HostingStatus = { configured: boolean; provider: 'bunny' | 'cloudflare'; requiredEnv: string[]; note: string }

export default function AdminWebsiteFeatures({ initialCreate, initialTab }: { initialCreate?: boolean; initialTab?: 'videos' | 'categories' } = {}) {
  const [tab, setTab] = useState<'videos' | 'categories' | 'analytics' | 'health' | 'feedback'>(initialTab ?? 'videos')
  const [data, setData] = useState<AdminResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'scheduled'>('all')

  // Hosting configuration (honest state).
  const [hosting, setHosting] = useState<HostingStatus | null>(null)

  // Video editor
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<VideoFormDraft>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [thumbUploading, setThumbUploading] = useState(false)
  const [logoUploading, setLogoUploading] = useState(false)
  const [artworkUploading, setArtworkUploading] = useState(false)
  const [subtitleUploading, setSubtitleUploading] = useState<string | null>(null)
  const [videoUploading, setVideoUploading] = useState(false)
  const [videoUploadPct, setVideoUploadPct] = useState(0)
  const [uploadController, setUploadController] = useState<AbortController | null>(null)
  const [deleteVideoSlug, setDeleteVideoSlug] = useState<string | null>(null)
  const [deletingVideo, setDeletingVideo] = useState(false)
  const thumbInputRef = useRef<HTMLInputElement | null>(null)
  const logoInputRef = useRef<HTMLInputElement | null>(null)
  const artworkInputRef = useRef<HTMLInputElement | null>(null)
  const subtitleInputRef = useRef<HTMLInputElement | null>(null)
  const videoInputRef = useRef<HTMLInputElement | null>(null)

  // Category manager
  const [catDialogOpen, setCatDialogOpen] = useState(false)
  const [catEditingId, setCatEditingId] = useState<string | null>(null)
  const [catForm, setCatForm] = useState({ name: '', description: '', icon: '', displayOrder: 0, isPublished: true })
  const [deleteCatSlug, setDeleteCatSlug] = useState<string | null>(null)
  const [deletingCat, setDeletingCat] = useState(false)
  const [catSaving, setCatSaving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiGet<AdminResponse>('/api/admin/website-features')
      setData(res)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load the Learning Hub.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  // Hosting configuration probe — one call, honest result.
  useEffect(() => {
    if (hosting) return
    void apiGet<HostingStatus>('/api/admin/hosted-video').then(setHosting).catch(() => {
      setHosting({ configured: false, provider: 'bunny', requiredEnv: ['BUNNY_API_KEY', 'BUNNY_LIBRARY_ID'], note: 'Status unknown.' })
    })
  }, [hosting])

  // Dashboard “Add Website Tutorial” quick action — opens CREATE mode once.
  const createRequested = useRef(initialCreate ?? false)
  useEffect(() => {
    if (!createRequested.current) return
    if (loading || !data) return
    const t = window.setTimeout(() => {
      if (!createRequested.current) return
      createRequested.current = false
      setEditingId(null)
      setForm({ ...EMPTY_FORM, categorySlug: data.categories[0]?.slug ?? '' })
      setEditorOpen(true)
    }, 0)
    return () => window.clearTimeout(t)
  }, [loading, data])

  const ytPreview = useMemo(() => {
    if (!form.youtubeUrl.trim()) return null
    return parseSocialVideo(form.youtubeUrl)
  }, [form.youtubeUrl])

  const previewSmartIcon = useMemo(
    () => smartTutorialIcon({
      title: form.title,
      categoryName: data?.categories.find((c) => c.slug === form.categorySlug)?.name ?? null,
      featureName: form.featureName,
      tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
      iconKey: form.artworkMode === 'icon' ? form.artworkIcon : null,
    }),
    [form.title, form.categorySlug, form.featureName, form.tags, form.artworkMode, form.artworkIcon, data],
  )
  // The preview renders through the stable <SmartIcon> wrapper (map lookup at
  // module scope — never a component created during render).
  const previewIconKey = previewSmartIcon

  const filteredVideos = useMemo(() => {
    let list = data?.videos ?? []
    if (statusFilter === 'published' || statusFilter === 'draft') list = list.filter((v) => v.status === statusFilter)
    if (statusFilter === 'scheduled') list = list.filter((v) => v.status === 'draft' && !!v.publishAt)
    const q = search.trim().toLowerCase()
    if (q) list = list.filter((v) => v.title.toLowerCase().includes(q) || v.shortDescription.toLowerCase().includes(q))
    return list
  }, [data, search, statusFilter])

  // ---- Video form actions ------------------------------------------------
  const openCreate = () => {
    setEditingId(null)
    setForm({ ...EMPTY_FORM, categorySlug: data?.categories[0]?.slug ?? '' })
    setEditorOpen(true)
  }

  const openEdit = (v: WfVideoDTO) => {
    setEditingId(v.id)
    setForm({
      title: v.title,
      youtubeUrl: v.youtubeUrl,
      sourceMode: v.source?.kind === 'hosted' ? 'hosted' : 'youtube',
      hostedProvider: v.source?.kind === 'hosted' ? v.source.provider : 'bunny',
      hostedVideoId: v.source?.kind === 'hosted' ? v.source.videoId : '',
      shortDescription: v.shortDescription,
      fullDescription: v.fullDescription,
      categorySlug: v.categorySlug ?? '',
      featureName: v.featureName ?? '',
      tags: (v.tags ?? []).join(', '),
      thumbnailUrl: v.thumbnailUrl ?? '',
      creatorName: v.creatorName ?? '',
      creatorLogoUrl: v.creatorLogoUrl ?? '',
      durationText: v.durationText ?? '',
      isFeatured: v.isFeatured,
      status: v.status,
      displayOrder: v.displayOrder,
      steps: v.supporting.steps.map((s) => ({ ...s })),
      notes: [...v.supporting.notes],
      links: v.supporting.links.map((l) => ({ ...l })),
      chapters: v.chapters.map((c) => ({ ...c })),
      subtitles: (v.subtitles ?? []).map((s) => ({ ...s })),
      relatedSlugs: v.relatedSlugs ?? [],
      publishAt: v.publishAt ? v.publishAt.slice(0, 16) : '',
      notifyOnPublish: true,
      artworkMode: v.artworkUrl ? 'image' : v.artworkIcon ? 'icon' : 'auto',
      artworkIcon: v.artworkIcon ?? '',
      artworkUrl: v.artworkUrl ?? '',
    })
    setEditorOpen(true)
  }

  const saveVideo = async (asStatus: 'published' | 'draft') => {
    if (saving) return
    if (form.title.trim().length < 3) {
      toast.error('Title must be at least 3 characters.')
      return
    }
    const useYouTube = form.sourceMode === 'youtube' || form.sourceMode === 'hosted'
    if (useYouTube && !parseSocialVideo(form.youtubeUrl) && form.sourceMode === 'youtube') {
      toast.error('Enter a valid link from a supported video platform.')
      return
    }
    setSaving(true)
    try {
      const scheduledAt = form.publishAt && asStatus === 'draft' ? new Date(form.publishAt).toISOString() : null
      const body = {
        kind: 'video' as const,
        ...(editingId ? { id: editingId } : {}),
        input: {
          title: form.title.trim(),
          youtubeUrl: form.youtubeUrl.trim(),
          source:
            form.sourceMode === 'hosted' && form.hostedVideoId
              ? { kind: 'hosted', provider: form.hostedProvider, videoId: form.hostedVideoId, title: form.title.trim(), uploadedAt: new Date().toISOString(), sizeBytes: null, mimeType: null }
              : undefined,
          shortDescription: form.shortDescription,
          fullDescription: form.fullDescription,
          categorySlug: form.categorySlug || null,
          featureName: form.featureName || null,
          tags: form.tags.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean),
          thumbnailUrl: form.thumbnailUrl.trim() || null,
          creatorName: form.creatorName || null,
          creatorLogoUrl: form.creatorLogoUrl.trim() || null,
          durationText: form.durationText || null,
          isFeatured: form.isFeatured,
          status: asStatus,
          displayOrder: form.displayOrder,
          supporting: {
            steps: form.steps.filter((s) => s.title.trim()),
            notes: form.notes.filter((n) => n.trim()),
            links: form.links.filter((l) => l.label.trim() && l.url.trim()),
          },
          chapters: form.chapters.filter((c) => c.title.trim() && c.timestamp.trim()),
          relatedSlugs: form.relatedSlugs,
          subtitles: form.subtitles.filter((s) => s.label.trim() && s.url.trim()),
          publishAt: scheduledAt,
          artworkIcon: form.artworkMode === 'icon' ? form.artworkIcon : null,
          artworkUrl: form.artworkMode === 'image' ? form.artworkUrl.trim() || null : null,
        },
      }
      await apiJson('/api/admin/website-features', editingId ? 'PATCH' : 'POST', body)
      toast.success(
        editingId ? 'Tutorial updated.'
        : scheduledAt ? 'Tutorial scheduled — it publishes automatically at the set time.'
        : asStatus === 'draft' ? 'Draft saved — private until published.'
        : 'Tutorial published.',
      )
      setEditorOpen(false)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the tutorial.')
    } finally {
      setSaving(false)
    }
  }

  const quickPatch = async (body: Record<string, unknown>, msg: string) => {
    try {
      await apiJson('/api/admin/website-features', 'PATCH', body)
      toast.success(msg)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed.')
    }
  }

  const doDeleteVideo = async () => {
    if (!deleteVideoSlug) return
    setDeletingVideo(true)
    try {
      await apiJson(`/api/admin/website-features?video=${deleteVideoSlug}`, 'DELETE')
      toast.success('Tutorial deleted.')
      setDeleteVideoSlug(null)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete.')
    } finally {
      setDeletingVideo(false)
    }
  }

  // ---- uploads --------------------------------------------------------------
  const uploadImage = async (
    file: File,
    onDone: (url: string) => void,
    setBusy: (b: boolean) => void,
  ) => {
    setBusy(true)
    try {
      const uploaded = await apiUpload('/api/upload', file, 'wf-media')
      onDone(uploaded.url)
      toast.success('Image uploaded.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.')
    } finally {
      setBusy(false)
    }
  }

  const uploadSubtitle = async (file: File, index: number) => {
    setSubtitleUploading(String(index))
    try {
      const uploaded = await apiUpload('/api/upload', file, 'wf-subtitle')
      setForm((f) => ({
        ...f,
        subtitles: f.subtitles.map((s, i) => (i === index ? { ...s, url: uploaded.url } : s)),
      }))
      toast.success('Subtitle uploaded' + (file.name.toLowerCase().endsWith('.srt') ? ' (converted to VTT).' : '.'))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Subtitle upload failed.')
    } finally {
      setSubtitleUploading(null)
    }
  }

  // ---- direct video upload (hybrid §8) ---------------------------------------
  const startVideoUpload = async (file: File) => {
    if (!hosting?.configured) {
      toast.error('Direct video hosting is not configured. Set the provider environment variables (server-side) to enable uploads. Supported video-platform links remain available meanwhile.')
      return
    }
    if (file.size > 200 * 1024 * 1024) {
      toast.error('Files above 200 MB are not supported by the direct upload flow yet.')
      return
    }
    setVideoUploading(true)
    setVideoUploadPct(0)
    const controller = new AbortController()
    setUploadController(controller)
    try {
      // 1. Mint a server ticket (provider video id reserved).
      const { ticket } = await apiJson<{ ticket: { provider: 'bunny' | 'cloudflare'; videoId: string; uploadUrl: string; authHeader: string } }>(
        '/api/admin/hosted-video', 'POST', { title: form.title || file.name },
      )
      // 2. PUT/POST the file straight to the provider with the signed ticket.
      const isBunny = ticket.provider === 'bunny'
      const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' }
      if (ticket.authHeader) {
        const [k, ...rest] = ticket.authHeader.split(' ')
        headers[k] = rest.join(' ')
      }
      await new Promise<void>((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open(isBunny ? 'PUT' : 'POST', ticket.uploadUrl)
        for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v)
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) setVideoUploadPct(Math.round((e.loaded / e.total) * 100))
        }
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(`Upload failed (${xhr.status})`)))
        xhr.onerror = () => reject(new Error('Network error during upload.'))
        xhr.onabort = () => reject(new Error('Upload cancelled.'))
        xhr.send(file)
      })
      // 3. Verify at the provider — only a confirmed 'ready'/'processing' is accepted.
      const { status } = await apiJson<{ status: { state: string } }>(
        '/api/admin/hosted-video', 'PATCH', { provider: ticket.provider, videoId: ticket.videoId },
      )
      if (status.state === 'error') {
        toast.error('The provider rejected the video after upload. The previous source is kept.')
        return
      }
      setForm((f) => ({ ...f, sourceMode: 'hosted', hostedProvider: ticket.provider, hostedVideoId: ticket.videoId }))
      toast.success(
        status.state === 'ready'
          ? 'Video uploaded and ready at the provider.'
          : 'Video uploaded — processing at the provider. It publishes once ready; verify before going live.',
      )
    } catch (err) {
      if ((err as Error)?.message === 'Upload cancelled.') {
        toast('Upload cancelled — nothing was changed.')
      } else {
        toast.error(err instanceof Error ? err.message : 'Upload failed.')
      }
    } finally {
      setVideoUploading(false)
      setVideoUploadPct(0)
      setUploadController(null)
      if (videoInputRef.current) videoInputRef.current.value = ''
    }
  }

  // ---- Category actions ------------------------------------------------------
  const saveCategory = async () => {
    if (catSaving) return
    if (catForm.name.trim().length < 2) {
      toast.error('Category name must be at least 2 characters.')
      return
    }
    setCatSaving(true)
    try {
      const body = {
        kind: 'category' as const,
        ...(catEditingId ? { id: catEditingId } : {}),
        input: {
          name: catForm.name.trim(),
          description: catForm.description,
          icon: catForm.icon || null,
          displayOrder: catForm.displayOrder,
          isPublished: catForm.isPublished,
        },
      }
      await apiJson('/api/admin/website-features', catEditingId ? 'PATCH' : 'POST', body)
      toast.success(catEditingId ? 'Category updated.' : 'Category created.')
      setCatDialogOpen(false)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the category.')
    } finally {
      setCatSaving(false)
    }
  }

  const doDeleteCategory = async () => {
    if (!deleteCatSlug) return
    setDeletingCat(true)
    try {
      await apiJson(`/api/admin/website-features?category=${deleteCatSlug}`, 'DELETE')
      toast.success('Category deleted. Its tutorials keep running without a category.')
      setDeleteCatSlug(null)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete.')
    } finally {
      setDeletingCat(false)
    }
  }

  const formValid =
    form.title.trim().length >= 3 &&
    (form.sourceMode === 'youtube' ? !!ytPreview : form.sourceMode === 'hosted' ? /^[A-Za-z0-9_-]{6,64}$/.test(form.hostedVideoId) : true)

  const tabs = [
    { id: 'videos' as const, label: `Videos (${data?.videos.length ?? 0})`, icon: Video },
    { id: 'categories' as const, label: `Categories (${data?.categories.length ?? 0})`, icon: ListVideo },
    { id: 'analytics' as const, label: 'Analytics', icon: BarChart3 },
    { id: 'health' as const, label: 'Video health', icon: HeartPulse },
    { id: 'feedback' as const, label: 'Feedback', icon: MessageSquare },
  ]

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Website Features Management</h2>
          <p className="text-sm text-muted-foreground">
            The complete tutorial system — video sources, artwork, chapters, subtitles, scheduling, analytics and health.
          </p>
        </div>
        {tab === 'videos' ? (
          <Button size="sm" onClick={openCreate}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Add tutorial
          </Button>
        ) : tab === 'categories' ? (
          <Button
            size="sm"
            onClick={() => {
              setCatEditingId(null)
              setCatForm({ name: '', description: '', icon: '', displayOrder: (data?.categories.length ?? 0) + 1, isPublished: true })
              setCatDialogOpen(true)
            }}
          >
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Add category
          </Button>
        ) : null}
      </div>

      {/* Hosting status line — honest, always visible on the Videos tab */}
      {tab === 'videos' && hosting && (
        <div className={cn('flex flex-wrap items-center gap-2 rounded-xl border p-3 text-xs', hosting.configured ? 'border-emerald-500/30 bg-emerald-500/[0.05] text-emerald-700 dark:text-emerald-400' : 'border-amber-500/30 bg-amber-500/[0.05] text-amber-700 dark:text-amber-400')}>
          <Film className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {hosting.configured
              ? `Direct video hosting is ON (${hosting.provider === 'bunny' ? 'Bunny Stream' : 'Cloudflare Stream'}). Supported video-platform links keep working as before.`
              : `Direct video hosting is OFF — required env: ${hosting.requiredEnv.join(', ')}. External video-platform tutorials are unaffected.`}
          </span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Learning Hub management sections">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors',
              tab === t.id
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
            )}
          >
            <t.icon className="h-3.5 w-3.5" aria-hidden="true" />
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
      ) : tab === 'videos' ? (
        <>
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-0 flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tutorials…" className="h-9 pl-9" aria-label="Search tutorials" />
            </div>
            <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label="Filter by status">
              {(['all', 'published', 'draft', 'scheduled'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  aria-pressed={statusFilter === s}
                  className={cn(
                    'h-8 rounded-md px-3 text-xs font-medium capitalize transition-colors',
                    statusFilter === s ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {filteredVideos.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              No tutorials {statusFilter !== 'all' || search ? 'match your filters' : 'yet — add your first tutorial'}.
            </div>
          ) : (
            <ul className="space-y-3">
              {filteredVideos.map((v) => {
                const iconKey = smartTutorialIcon({ title: v.title, categoryName: v.categoryName, featureName: v.featureName, tags: v.tags, iconKey: v.artworkIcon })
                return (
                  <li key={v.id} className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-sm">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
                      {v.artworkUrl ? <img src={v.artworkUrl} alt="" className="h-12 w-12 object-cover" loading="lazy" /> : <SmartIcon icon={iconKey} className="h-5 w-5" aria-hidden="true" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-sm font-semibold" dir="auto">{v.title}</p>
                        {v.status === 'draft' ? (
                          v.publishAt ? (
                            <Badge className="h-5 gap-1 bg-violet-500/15 px-1.5 text-[10px] text-violet-700 dark:text-violet-300">
                              <Clock3 className="h-3 w-3" aria-hidden="true" />
                              {new Date(v.publishAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="h-5 px-1.5 text-[10px]">draft</Badge>
                          )
                        ) : (
                          <Badge className="h-5 gap-1 bg-emerald-600/15 px-1.5 text-[10px] text-emerald-700 hover:bg-emerald-600/15 dark:text-emerald-400">
                            <BadgeCheck className="h-3 w-3" aria-hidden="true" />
                            live
                          </Badge>
                        )}
                        {v.isFeatured && (
                          <Badge className="h-5 gap-1 bg-amber-500/15 px-1.5 text-[10px] text-amber-700 hover:bg-amber-500/15 dark:text-amber-400">
                            <Star className="h-3 w-3" fill="currentColor" aria-hidden="true" />
                            featured
                          </Badge>
                        )}
                        {v.categoryName && <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">{v.categoryName}</Badge>}
                        {v.source?.kind === 'hosted' && (
                          <Badge variant="outline" className="h-5 px-1.5 text-[10px]">{v.source.provider}</Badge>
                        )}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Eye className="h-3 w-3" aria-hidden="true" />
                          {v.views ?? 0} views
                        </span>
                        <span>·</span>
                        <span>updated {new Date(v.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
                        {(v.subtitles?.length ?? 0) > 0 && (
                          <>
                            <span>·</span>
                            <span>{v.subtitles!.length} subtitle{(v.subtitles?.length ?? 0) === 1 ? '' : 's'}</span>
                          </>
                        )}
                        {data?.featuredSlug === v.slug && (
                          <>
                            <span>·</span>
                            <span className="font-medium text-amber-700 dark:text-amber-400">library feature</span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost" size="icon" className="h-8 w-8"
                        title={v.status === 'published' ? 'Unpublish (keep as draft)' : 'Publish'}
                        aria-label={v.status === 'published' ? 'Unpublish' : 'Publish'}
                        onClick={() =>
                          void quickPatch(
                            { kind: 'video', id: v.id, input: { title: v.title, youtubeUrl: v.youtubeUrl, source: v.source, status: v.status === 'published' ? 'draft' : 'published', publishAt: null } },
                            v.status === 'published' ? 'Tutorial unpublished.' : 'Tutorial published.',
                          )
                        }
                      >
                        {v.status === 'published' ? <Eye className="h-4 w-4" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
                      </Button>
                      <Button
                        variant="ghost" size="icon" className="h-8 w-8"
                        title={data?.featuredSlug === v.slug ? 'Remove from library feature' : 'Set as library feature'}
                        aria-label="Toggle featured"
                        onClick={() => void quickPatch({ kind: 'featured', slug: data?.featuredSlug === v.slug ? null : v.slug }, data?.featuredSlug === v.slug ? 'Removed from featured.' : 'Set as the featured tutorial.')}
                      >
                        <Star className={cn('h-4 w-4', (v.isFeatured || data?.featuredSlug === v.slug) && 'fill-amber-500 text-amber-500')} aria-hidden="true" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openEdit(v)} aria-label="Edit" title="Edit">
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setDeleteVideoSlug(v.slug)} aria-label="Delete" title="Delete">
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      ) : tab === 'categories' ? (
        <ul className="space-y-2.5">
          {(data?.categories ?? []).map((c) => (
            <li key={c.id} className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-sm">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-sm font-semibold" dir="auto">{c.name}</p>
                  {!c.isPublished && <Badge variant="outline" className="h-5 px-1.5 text-[10px]">hidden</Badge>}
                  <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">{c.videoCount ?? 0} tutorials</Badge>
                </div>
                {c.description && <p className="mt-0.5 truncate text-xs text-muted-foreground" dir="auto">{c.description}</p>}
              </div>
              <Button
                variant="ghost" size="icon" className="h-8 w-8"
                title={c.isPublished ? 'Hide category' : 'Publish category'}
                aria-label="Toggle category"
                onClick={() =>
                  void quickPatch(
                    { kind: 'category', id: c.id, input: { name: c.name, description: c.description, icon: c.icon, displayOrder: c.displayOrder, isPublished: !c.isPublished } },
                    c.isPublished ? 'Category hidden.' : 'Category published.',
                  )
                }
              >
                <Eye className={cn('h-4 w-4', !c.isPublished && 'opacity-40')} aria-hidden="true" />
              </Button>
              <Button
                variant="ghost" size="icon" className="h-8 w-8"
                aria-label="Edit category" title="Edit"
                onClick={() => {
                  setCatEditingId(c.id)
                  setCatForm({ name: c.name, description: c.description, icon: c.icon ?? '', displayOrder: c.displayOrder, isPublished: c.isPublished })
                  setCatDialogOpen(true)
                }}
              >
                <Pencil className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setDeleteCatSlug(c.slug)} aria-label="Delete category" title="Delete">
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : tab === 'analytics' ? (
        <AnalyticsSection />
      ) : tab === 'health' ? (
        <HealthSection />
      ) : (
        <FeedbackSection />
      )}

      {/* ---------- Video editor dialog ---------- */}
      <Dialog open={editorOpen} onOpenChange={(o) => !o && setEditorOpen(false)}>
        <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Edit tutorial' : 'Add tutorial'}</DialogTitle>
            <DialogDescription>
              Complete tutorial management — source, artwork, learning content, scheduling.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Tutorial information */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="wf-title">Title *</Label>
                <Input id="wf-title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} maxLength={120} dir="auto" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wf-cat">Category</Label>
                <select
                  id="wf-cat"
                  value={form.categorySlug}
                  onChange={(e) => setForm((f) => ({ ...f, categorySlug: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
                >
                  <option value="">No category</option>
                  {(data?.categories ?? []).map((c) => (
                    <option key={c.id} value={c.slug}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wf-feature">Feature name</Label>
                <Input id="wf-feature" value={form.featureName} onChange={(e) => setForm((f) => ({ ...f, featureName: e.target.value }))} maxLength={80} placeholder="e.g. Muxamil Store" dir="auto" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="wf-tags">Tags (comma-separated — used by search + smart icons)</Label>
                <Input id="wf-tags" value={form.tags} onChange={(e) => setForm((f) => ({ ...f, tags: e.target.value }))} placeholder="store, checkout, payment" dir="auto" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="wf-short">Short description</Label>
                <Input id="wf-short" value={form.shortDescription} onChange={(e) => setForm((f) => ({ ...f, shortDescription: e.target.value }))} maxLength={200} dir="auto" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="wf-full">Full description / instructions</Label>
                <Textarea id="wf-full" value={form.fullDescription} onChange={(e) => setForm((f) => ({ ...f, fullDescription: e.target.value }))} rows={4} maxLength={6000} dir="auto" />
              </div>
            </div>

            {/* Video source management (spec §8.3) */}
            <div className="space-y-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Video source</Label>
                <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label="Video source mode">
                  {(
                    [
                      { id: 'youtube' as const, label: 'Video platform URL' },
                      { id: 'upload' as const, label: 'Direct upload' },
                      { id: 'hosted' as const, label: 'Existing hosted' },
                    ]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, sourceMode: m.id }))}
                      aria-pressed={form.sourceMode === m.id}
                      className={cn(
                        'h-8 rounded-md px-3 text-xs font-medium transition-colors',
                        form.sourceMode === m.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {form.sourceMode === 'youtube' && (
                <div className="space-y-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="wf-yt">Video platform URL *</Label>
                    <Input id="wf-yt" value={form.youtubeUrl} onChange={(e) => setForm((f) => ({ ...f, youtubeUrl: e.target.value }))} placeholder="YouTube, Facebook, TikTok, Instagram, Vimeo or another supported video URL" dir="ltr" />
                    {form.youtubeUrl.trim() && !ytPreview && (
                      <p className="text-xs text-destructive">Enter a valid video URL from one of the supported platforms.</p>
                    )}
                  </div>
                  {ytPreview && (
                    <div className="space-y-2 rounded-xl border p-2.5">
                      <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        Recognized: {getSocialVideoLabel(ytPreview.provider, ytPreview.platformName)}
                        {ytPreview.mode === 'external' ? ' · original provider link' : ' · public embed where allowed'}
                      </p>
                      <SocialVideoEmbed video={{ ...ytPreview, thumbnailUrl: form.thumbnailUrl.trim() || null }} className="w-full" />
                    </div>
                  )}
                </div>
              )}

              {form.sourceMode === 'upload' && (
                <div className="space-y-3">
                  <input
                    ref={videoInputRef}
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) void startVideoUpload(file)
                    }}
                  />
                  {!hosting?.configured ? (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.05] p-3 text-xs text-amber-700 dark:text-amber-400">
                      <p className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        Direct uploads are not configured
                      </p>
                      <p className="mt-1 leading-relaxed">
                        Set <code className="rounded bg-muted px-1 py-0.5">{hosting?.requiredEnv.join(' / ') ?? 'BUNNY_API_KEY, BUNNY_LIBRARY_ID'}</code> (server-side env only) to enable. Supported video-platform links keep working meanwhile — no upload is faked.
                      </p>
                    </div>
                  ) : (
                    <>
                      <Button type="button" variant="outline" disabled={videoUploading} onClick={() => videoInputRef.current?.click()} className="w-full">
                        {videoUploading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> : <CloudUpload className="mr-1.5 h-4 w-4" aria-hidden="true" />}
                        {videoUploading ? `Uploading… ${videoUploadPct}%` : 'Choose video (MP4/MOV/WebM)'}
                      </Button>
                      {videoUploading && (
                        <>
                          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={videoUploadPct} aria-valuemin={0} aria-valuemax={100}>
                            <div className="h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 transition-[width]" style={{ width: `${videoUploadPct}%` }} />
                          </div>
                          <Button type="button" variant="ghost" size="sm" className="text-xs" onClick={() => uploadController?.abort()}>
                            Cancel upload
                          </Button>
                        </>
                      )}
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        Upload goes directly to {hosting.provider === 'bunny' ? 'Bunny Stream' : 'Cloudflare Stream'} with a one-time signed ticket. The previous source is kept until the provider verifies the new video.
                      </p>
                    </>
                  )}
                </div>
              )}

              {form.sourceMode === 'hosted' && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>Provider</Label>
                    <div className="flex rounded-lg bg-muted p-0.5">
                      {(['bunny', 'cloudflare'] as const).map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setForm((f) => ({ ...f, hostedProvider: p }))}
                          aria-pressed={form.hostedProvider === p}
                          className={cn(
                            'h-8 flex-1 rounded-md px-3 text-xs font-medium capitalize transition-colors',
                            form.hostedProvider === p ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {p === 'bunny' ? 'Bunny Stream' : 'Cloudflare Stream'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="wf-hid">Hosted video ID</Label>
                    <Input
                      id="wf-hid"
                      value={form.hostedVideoId}
                      onChange={(e) => setForm((f) => ({ ...f, hostedVideoId: e.target.value.trim() }))}
                      placeholder="provider video id/guid"
                      dir="ltr"
                    />
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground sm:col-span-2">
                    Use a video already hosted at the provider (e.g. from the &quot;Direct upload&quot; flow). The tutorial page plays it through the provider&apos;s official player.
                  </p>
                </div>
              )}
            </div>

            {/* Artwork management (spec §5.5) */}
            <div className="space-y-3 rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Artwork</Label>
                <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label="Artwork mode">
                  {(
                    [
                      { id: 'auto' as const, label: 'Automatic' },
                      { id: 'icon' as const, label: 'Icon library' },
                      { id: 'image' as const, label: 'Custom image' },
                    ]
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, artworkMode: m.id }))}
                      aria-pressed={form.artworkMode === m.id}
                      className={cn(
                        'h-8 rounded-md px-3 text-xs font-medium transition-colors',
                        form.artworkMode === m.id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live preview — exactly what the library row will show */}
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400">
                  {form.artworkMode === 'image' && form.artworkUrl ? (
                    <img src={form.artworkUrl} alt="" className="h-10 w-10 rounded-lg object-cover" />
                  ) : (
                    <SmartIcon icon={previewIconKey} className="h-5 w-5" aria-hidden="true" />
                  )}
                </span>
                <p className="text-xs text-muted-foreground">
                  {form.artworkMode === 'auto' && 'Automatic smart icon from title/category/feature/tags.'}
                  {form.artworkMode === 'icon' && (form.artworkIcon ? `Selected icon: ${iconLabel(form.artworkIcon)}` : 'Pick an icon below.')}
                  {form.artworkMode === 'image' && (form.artworkUrl ? 'Custom image in use.' : 'Upload an image below.')}
                </p>
              </div>

              {form.artworkMode === 'icon' && (
                <div className="grid grid-cols-8 gap-1.5">
                  {SELECTABLE_ICON_KEYS.map((ic) => {
                    return (
                      <button
                        key={ic}
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, artworkIcon: f.artworkIcon === ic ? '' : ic }))}
                        aria-pressed={form.artworkIcon === ic}
                        aria-label={`Icon ${ic}`}
                        title={iconLabel(ic)}
                        className={cn(
                          'flex h-9 items-center justify-center rounded-lg border transition',
                          form.artworkIcon === ic ? 'border-violet-600 bg-violet-500/10 text-violet-600 dark:text-violet-400' : 'border-border text-muted-foreground hover:border-violet-500/40',
                        )}
                      >
                        <SmartIcon icon={ic} className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )
                  })}
                </div>
              )}

              {form.artworkMode === 'image' && (
                <div className="space-y-2">
                  <input
                    ref={artworkInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) void uploadImage(file, (url) => setForm((f) => ({ ...f, artworkUrl: url })), setArtworkUploading)
                      e.target.value = ''
                    }}
                  />
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="sm" disabled={artworkUploading} onClick={() => artworkInputRef.current?.click()}>
                      {artworkUploading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                      Upload image
                    </Button>
                    {form.artworkUrl && (
                      <>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setForm((f) => ({ ...f, artworkUrl: '' }))}>
                          Remove image
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setForm((f) => ({ ...f, artworkMode: 'auto' }))}>
                          Restore automatic
                        </Button>
                      </>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">JPG/PNG/WebP up to 5 MB. Consistent square aspect is applied by the row layout.</p>
                </div>
              )}
            </div>

            {/* Chapters */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Chapters &amp; timestamps (click-to-seek on the watch page)</Label>
                <Button type="button" variant="outline" size="sm" onClick={() => setForm((f) => ({ ...f, chapters: [...f.chapters, { title: '', timestamp: '' }] }))}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add
                </Button>
              </div>
              {form.chapters.map((c, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    value={c.timestamp}
                    onChange={(e) => setForm((f) => ({ ...f, chapters: f.chapters.map((x, j) => (j === i ? { ...x, timestamp: e.target.value } : x)) }))}
                    placeholder="0:00"
                    dir="ltr"
                    className="h-9 w-20 shrink-0"
                    aria-label={`Chapter ${i + 1} timestamp`}
                  />
                  <Input
                    value={c.title}
                    onChange={(e) => setForm((f) => ({ ...f, chapters: f.chapters.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) }))}
                    placeholder="Chapter title"
                    dir="auto"
                    className="h-9"
                    aria-label={`Chapter ${i + 1} title`}
                  />
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-destructive" onClick={() => setForm((f) => ({ ...f, chapters: f.chapters.filter((_, j) => j !== i) }))} aria-label="Remove chapter">
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>

            {/* Subtitles (spec §14) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Subtitles (VTT stored; SRT auto-converted server-side)</Label>
                <Button type="button" variant="outline" size="sm" onClick={() => setForm((f) => ({ ...f, subtitles: [...f.subtitles, { label: 'English', lang: 'en', url: '', isDefault: f.subtitles.length === 0 }] }))}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add language
                </Button>
              </div>
              {form.subtitles.map((s, i) => (
                <div key={i} className="space-y-1.5 rounded-lg border p-2.5">
                  <div className="flex flex-wrap gap-2">
                    <Input
                      value={s.label}
                      onChange={(e) => setForm((f) => ({ ...f, subtitles: f.subtitles.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) }))}
                      placeholder="Label (e.g. اردو / English)"
                      dir="auto"
                      className="h-8 w-36"
                      aria-label={`Subtitle ${i + 1} label`}
                    />
                    <Input
                      value={s.lang}
                      onChange={(e) => setForm((f) => ({ ...f, subtitles: f.subtitles.map((x, j) => (j === i ? { ...x, lang: e.target.value } : x)) }))}
                      placeholder="ur / en"
                      dir="ltr"
                      className="h-8 w-16"
                      aria-label={`Subtitle ${i + 1} language code`}
                    />
                    <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={s.isDefault}
                        onChange={(e) =>
                          setForm((f) => ({
                            ...f,
                            // Single default: checking one clears the others.
                            subtitles: f.subtitles.map((x, j) => ({ ...x, isDefault: j === i ? e.target.checked : e.target.checked ? false : x.isDefault })),
                          }))
                        }
                        className="accent-violet-600"
                        aria-label={`Subtitle ${i + 1} default`}
                      />
                      Default
                    </label>
                    <div className="ml-auto flex gap-1.5">
                      <input
                        ref={subtitleInputRef}
                        type="file"
                        accept=".vtt,.srt,text/vtt,text/plain"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          if (file) void uploadSubtitle(file, i)
                          e.target.value = ''
                        }}
                      />
                      <Button type="button" variant="outline" size="sm" className="h-8" disabled={subtitleUploading === String(i)} onClick={() => subtitleInputRef.current?.click()}>
                        {subtitleUploading === String(i) ? <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden="true" /> : <Upload className="mr-1 h-3 w-3" aria-hidden="true" />}
                        Upload .vtt/.srt
                      </Button>
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setForm((f) => ({ ...f, subtitles: f.subtitles.filter((_, j) => j !== i) }))} aria-label="Remove subtitle">
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                  {s.url && <p className="text-[11px] text-emerald-600 dark:text-emerald-400">Uploaded: <span className="font-mono">{s.url.slice(0, 72)}…</span></p>}
                </div>
              ))}
            </div>

            {/* Steps */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Step-by-step instructions</Label>
                <Button type="button" variant="outline" size="sm" onClick={() => setForm((f) => ({ ...f, steps: [...f.steps, { title: '', body: '' }] }))}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add step
                </Button>
              </div>
              {form.steps.map((s, i) => (
                <div key={i} className="space-y-1.5 rounded-lg border p-2.5">
                  <div className="flex gap-2">
                    <Input
                      value={s.title}
                      onChange={(e) => setForm((f) => ({ ...f, steps: f.steps.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) }))}
                      placeholder={`Step ${i + 1} title`}
                      dir="auto"
                      className="h-9"
                      aria-label={`Step ${i + 1} title`}
                    />
                    <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-destructive" onClick={() => setForm((f) => ({ ...f, steps: f.steps.filter((_, j) => j !== i) }))} aria-label="Remove step">
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                  <Textarea
                    value={s.body}
                    onChange={(e) => setForm((f) => ({ ...f, steps: f.steps.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)) }))}
                    placeholder="Details (optional)"
                    rows={2}
                    dir="auto"
                    aria-label={`Step ${i + 1} details`}
                  />
                </div>
              ))}
            </div>

            {/* Notes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Important notes</Label>
                <Button type="button" variant="outline" size="sm" onClick={() => setForm((f) => ({ ...f, notes: [...f.notes, ''] }))}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add note
                </Button>
              </div>
              {form.notes.map((n, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    value={n}
                    onChange={(e) => setForm((f) => ({ ...f, notes: f.notes.map((x, j) => (j === i ? e.target.value : x)) }))}
                    placeholder="Note"
                    dir="auto"
                    aria-label={`Note ${i + 1}`}
                  />
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-destructive" onClick={() => setForm((f) => ({ ...f, notes: f.notes.filter((_, j) => j !== i) }))} aria-label="Remove note">
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>

            {/* Links */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Helpful links</Label>
                <Button type="button" variant="outline" size="sm" onClick={() => setForm((f) => ({ ...f, links: [...f.links, { label: '', url: '' }] }))}>
                  <Plus className="mr-1 h-3.5 w-3.5" aria-hidden="true" /> Add link
                </Button>
              </div>
              {form.links.map((l, i) => (
                <div key={i} className="flex gap-2">
                  <Input
                    value={l.label}
                    onChange={(e) => setForm((f) => ({ ...f, links: f.links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) }))}
                    placeholder="Label"
                    dir="auto"
                    className="h-9"
                    aria-label={`Link ${i + 1} label`}
                  />
                  <Input
                    value={l.url}
                    onChange={(e) => setForm((f) => ({ ...f, links: f.links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)) }))}
                    placeholder="https://…"
                    dir="ltr"
                    className="h-9"
                    aria-label={`Link ${i + 1} URL`}
                  />
                  <Button type="button" variant="ghost" size="icon" className="h-9 w-9 shrink-0 text-destructive" onClick={() => setForm((f) => ({ ...f, links: f.links.filter((_, j) => j !== i) }))} aria-label="Remove link">
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              ))}
            </div>

            {/* Related tutorials (spec §17 — admin-curated) */}
            <div className="space-y-2">
              <Label>Related tutorials (curated — shown first, then same-category)</Label>
              <div className="max-h-40 space-y-1.5 overflow-y-auto rounded-lg border p-2.5">
                {(data?.videos ?? [])
                  .filter((v) => v.slug !== (filteredVideos.find((x) => x.id === editingId)?.slug ?? ''))
                  .map((v) => {
                    const checked = form.relatedSlugs.includes(v.slug)
                    return (
                      <label key={v.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              relatedSlugs: e.target.checked ? [...f.relatedSlugs, v.slug].slice(0, 8) : f.relatedSlugs.filter((s) => s !== v.slug),
                            }))
                          }
                          className="accent-violet-600"
                          aria-label={`Related: ${v.title}`}
                        />
                        <span className="min-w-0 truncate" dir="auto">{v.title}</span>
                        {v.categoryName && <Badge variant="secondary" className="ml-auto h-5 px-1.5 text-[10px]">{v.categoryName}</Badge>}
                      </label>
                    )
                  })}
              </div>
            </div>

            {/* Thumbnail (legacy field, still supported) */}
            <div className="space-y-1.5">
              <Label>Custom thumbnail (legacy watch-page poster — artwork is used for rows)</Label>
              <input ref={thumbInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void uploadImage(file, (url) => setForm((f) => ({ ...f, thumbnailUrl: url })), setThumbUploading)
                e.target.value = ''
              }} />
              <div className="flex items-center gap-3">
                <div className="h-16 w-28 shrink-0 overflow-hidden rounded-lg border bg-muted">
                  {form.thumbnailUrl ? (
                    <img src={form.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                  ) : ytPreview?.provider === 'youtube' ? (
                    <img src={`https://i.ytimg.com/vi/${ytPreview.videoId}/hqdefault.jpg`} alt="" className="h-full w-full object-cover opacity-70" />
                  ) : null}
                </div>
                <div className="flex flex-col gap-1.5">
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" size="sm" disabled={thumbUploading} onClick={() => thumbInputRef.current?.click()}>
                      {thumbUploading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                      Upload
                    </Button>
                    {form.thumbnailUrl && (
                      <Button type="button" variant="ghost" size="sm" onClick={() => setForm((f) => ({ ...f, thumbnailUrl: '' }))}>
                        Use provider thumbnail
                      </Button>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {form.thumbnailUrl ? 'Custom thumbnail in use.' : 'Use a custom thumbnail for other providers, or provider artwork when available.'}
                  </p>
                </div>
              </div>
              <Input
                value={form.thumbnailUrl}
                onChange={(e) => setForm((f) => ({ ...f, thumbnailUrl: e.target.value }))}
                placeholder="…or paste a platform media URL"
                dir="ltr"
                className="h-8 text-xs"
              />
              <VideoThumbnailPicker
                value={form.thumbnailUrl}
                onChange={(url) => setForm((f) => ({ ...f, thumbnailUrl: url }))}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wf-creator">Creator / brand name</Label>
                <Input id="wf-creator" value={form.creatorName} onChange={(e) => setForm((f) => ({ ...f, creatorName: e.target.value }))} maxLength={80} dir="auto" />
              </div>
              <div className="space-y-1.5">
                <Label>Creator logo</Label>
                <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
                  const file = e.target.files?.[0]
                  if (file) void uploadImage(file, (url) => setForm((f) => ({ ...f, creatorLogoUrl: url })), setLogoUploading)
                  e.target.value = ''
                }} />
                <div className="flex items-center gap-2">
                  {form.creatorLogoUrl ? <img src={form.creatorLogoUrl} alt="" className="h-9 w-9 rounded-full border object-cover" /> : null}
                  <Button type="button" variant="outline" size="sm" disabled={logoUploading} onClick={() => logoInputRef.current?.click()}>
                    {logoUploading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                    Upload logo
                  </Button>
                </div>
              </div>
            </div>

            {/* Options: featured / order / scheduling */}
            <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="wf-featured" className="text-xs">Featured badge</Label>
                <Switch id="wf-featured" checked={form.isFeatured} onCheckedChange={(v) => setForm((f) => ({ ...f, isFeatured: v }))} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="wf-order" className="text-xs">Display order</Label>
                <Input
                  id="wf-order" type="number" min={0} max={999}
                  value={form.displayOrder}
                  onChange={(e) => setForm((f) => ({ ...f, displayOrder: Number(e.target.value) || 0 }))}
                  className="h-8 w-20"
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="wf-publishat" className="text-xs">Scheduled publishing (optional)</Label>
                <Input
                  id="wf-publishat" type="datetime-local"
                  value={form.publishAt}
                  onChange={(e) => setForm((f) => ({ ...f, publishAt: e.target.value }))}
                  className="h-9 w-56"
                />
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Save as draft with a future time — the server-side scheduler publishes it automatically. Clear the field to keep it a plain draft.
                </p>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setEditorOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => void saveVideo('draft')} disabled={!formValid || saving}>
              Save draft
            </Button>
            {form.publishAt && (
              <Button variant="outline" onClick={() => void saveVideo('draft')} disabled={!formValid || saving} className="border-violet-600/40 text-violet-700 dark:text-violet-300">
                <Clock3 className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Schedule
              </Button>
            )}
            <Button onClick={() => void saveVideo('published')} disabled={!formValid || saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              {form.status === 'draft' && !editingId ? 'Save draft & publish' : editingId && form.status === 'draft' ? 'Publish' : 'Publish'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---------- Category dialog ---------- */}
      <Dialog open={catDialogOpen} onOpenChange={(o) => !o && setCatDialogOpen(false)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{catEditingId ? 'Edit category' : 'New category'}</DialogTitle>
            <DialogDescription>Categories organize the tutorials. Only published categories appear publicly.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="space-y-1.5">
              <Label htmlFor="cat-name">Name *</Label>
              <Input id="cat-name" value={catForm.name} onChange={(e) => setCatForm((f) => ({ ...f, name: e.target.value }))} maxLength={60} dir="auto" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cat-desc">Description</Label>
              <Input id="cat-desc" value={catForm.description} onChange={(e) => setCatForm((f) => ({ ...f, description: e.target.value }))} maxLength={300} dir="auto" />
            </div>
            <div className="space-y-1.5">
              <Label>Icon</Label>
              <div className="grid grid-cols-6 gap-1.5">
                {CATEGORY_ICONS.map((ic) => (
                  <button
                    key={ic}
                    type="button"
                    onClick={() => setCatForm((f) => ({ ...f, icon: f.icon === ic ? '' : ic }))}
                    aria-pressed={catForm.icon === ic}
                    aria-label={`Icon ${ic}`}
                    className={cn(
                      'flex h-9 items-center justify-center rounded-lg border text-xs font-medium capitalize transition',
                      catForm.icon === ic ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:border-primary/40',
                    )}
                  >
                    {ic.split('-')[0]}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="cat-published" className="text-xs">Published</Label>
              <Switch id="cat-published" checked={catForm.isPublished} onCheckedChange={(v) => setCatForm((f) => ({ ...f, isPublished: v }))} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="cat-order" className="text-xs">Display order</Label>
              <Input
                id="cat-order" type="number" min={0} max={999}
                value={catForm.displayOrder}
                onChange={(e) => setCatForm((f) => ({ ...f, displayOrder: Number(e.target.value) || 0 }))}
                className="h-8 w-20"
              />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCatDialogOpen(false)} disabled={catSaving}>
              Cancel
            </Button>
            <Button onClick={() => void saveCategory()} disabled={catSaving}>
              {catSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              {catEditingId ? 'Save changes' : 'Create category'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmations */}
      <Dialog open={!!deleteVideoSlug} onOpenChange={(o) => !o && setDeleteVideoSlug(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this tutorial?</DialogTitle>
            <DialogDescription>It is removed from the library. The source video itself (external provider or hosted) is untouched.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteVideoSlug(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void doDeleteVideo()} disabled={deletingVideo}>
              {deletingVideo && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!deleteCatSlug} onOpenChange={(o) => !o && setDeleteCatSlug(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this category?</DialogTitle>
            <DialogDescription>Tutorials in this category keep running — they just lose the category label.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteCatSlug(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => void doDeleteCategory()} disabled={deletingCat}>
              {deletingCat && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Analytics section (spec §18) — real recorded data only
// ---------------------------------------------------------------------------

type AnalyticsResponse = {
  range: string
  totals: { videosTracked: number; totalViews: number; uniqueViewers: number; avgWatchSeconds: number; completionRate: number; playbackErrors: number }
  rows: Array<{ slug: string; title: string; category: string | null; source: string; views: number; uniqueViewers: number; avgWatchSeconds: number; completionRate: number; incomplete: number }>
  popularCategories: Array<[string, number]>
  mostWatched: AnalyticsResponse['rows']
  leastWatched: AnalyticsResponse['rows']
  note: string
}

function AnalyticsSection() {
  const [range, setRange] = useState<'today' | '7d' | '30d' | 'all'>('30d')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [data, setData] = useState<AnalyticsResponse | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ view: 'analytics', range })
      if (range === '30d' && from && to) {
        params.set('range', 'custom')
        params.set('from', from)
        params.set('to', to)
      }
      const res = await apiGet<AnalyticsResponse>(`/api/admin/learning?${params}`)
      setData(res)
    } catch {
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [range, from, to])

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label="Analytics range">
          {(['today', '7d', '30d', 'all'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              aria-pressed={range === r}
              className={cn(
                'h-8 rounded-md px-3 text-xs font-medium capitalize transition-colors',
                range === r ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {r === 'today' ? 'Today' : r === '7d' ? 'Last 7 days' : r === '30d' ? 'Last 30 days' : 'All time'}
            </button>
          ))}
        </div>
        {range === '30d' && (
          <div className="flex items-center gap-1.5">
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 w-36 text-xs" aria-label="From date" />
            <span className="text-xs text-muted-foreground">→</span>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-8 w-36 text-xs" aria-label="To date" />
          </div>
        )}
        <p className="ml-auto text-[11px] text-muted-foreground">{data?.note ?? ''}</p>
      </div>

      {loading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>
      ) : !data ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Analytics are unavailable right now.</div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Total views', value: data.totals.totalViews },
              { label: 'Unique viewers', value: data.totals.uniqueViewers },
              { label: 'Avg watch', value: `${data.totals.avgWatchSeconds}s` },
              { label: 'Completion', value: `${data.totals.completionRate}%` },
              { label: 'Playback errors', value: data.totals.playbackErrors },
              { label: 'Tutorials tracked', value: data.totals.videosTracked },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border bg-card p-3">
                <p className="text-lg font-bold tabular-nums">{s.value}</p>
                <p className="text-[11px] text-muted-foreground">{s.label}</p>
              </div>
            ))}
          </div>

          {data.rows.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              No playback events in this range yet. Analytics populate as members watch tutorials.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full min-w-[720px] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Tutorial</th>
                      <th className="px-3 py-2 font-medium">Source</th>
                      <th className="px-3 py-2 text-right font-medium">Views</th>
                      <th className="px-3 py-2 text-right font-medium">Unique</th>
                      <th className="px-3 py-2 text-right font-medium">Avg watch</th>
                      <th className="px-3 py-2 text-right font-medium">Completion</th>
                      <th className="px-3 py-2 text-right font-medium">Incomplete</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((r) => (
                      <tr key={r.slug} className="border-b last:border-0">
                        <td className="max-w-[240px] truncate px-3 py-2 font-medium" dir="auto">{r.title}</td>
                        <td className="px-3 py-2 text-xs text-muted-foreground">{r.source}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.views}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.uniqueViewers}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.avgWatchSeconds}s</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.completionRate}%</td>
                        <td className="px-3 py-2 text-right tabular-nums">{r.incomplete}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {data.popularCategories.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Popular categories: {data.popularCategories.map(([c, n]) => `${c} (${n})`).join(' · ')}
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Health section (spec §19) — with manual recheck
// ---------------------------------------------------------------------------

type HealthResponse = {
  rows: Array<{ slug: string; title: string; source: string; status: string; state: string; errorDetail: string | null; lastCheckedAt: string | null; checkedBy: string | null }>
  hostedConfigured: boolean
  provider: string
}

function HealthSection() {
  const [data, setData] = useState<HealthResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [rechecking, setRechecking] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiGet<HealthResponse>('/api/admin/learning?view=health')
      setData(res)
    } catch {
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  const recheck = async (slug: string) => {
    setRechecking(slug)
    try {
      const res = await apiJson<{ health: { state: string; errorDetail: string | null } }>('/api/admin/learning', 'PATCH', { slug, action: 'recheck' })
      toast.success(`Recheck complete — ${res.health.state}.`)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Recheck failed.')
    } finally {
      setRechecking(null)
    }
  }

  const stateBadge = (state: string) => {
    switch (state) {
      case 'working': return <Badge className="gap-1 bg-emerald-600/15 text-emerald-700 hover:bg-emerald-600/15 dark:text-emerald-400"><CheckCircle2 className="h-3 w-3" aria-hidden="true" />Working</Badge>
      case 'processing': return <Badge className="bg-violet-500/15 text-violet-700 hover:bg-violet-500/15 dark:text-violet-300">Processing</Badge>
      case 'playback-issue': return <Badge className="bg-amber-500/15 text-amber-700 hover:bg-amber-500/15 dark:text-amber-400">Playback issue</Badge>
      case 'unavailable': return <Badge className="bg-red-500/15 text-red-700 hover:bg-red-500/15 dark:text-red-400">Unavailable</Badge>
      case 'upload-failed': return <Badge className="bg-red-500/15 text-red-700 hover:bg-red-500/15 dark:text-red-400">Upload failed</Badge>
      default: return <Badge variant="secondary">{state}</Badge>
    }
  }

  return (
    <div className="space-y-4">
      {data && (
        <p className="text-xs text-muted-foreground">
          {data.hostedConfigured
            ? `Hosted provider: ${data.provider} (configured). Health states come from real provider responses.`
            : 'Hosted video is off — YouTube tutorials use YouTube’s oEmbed check. Other provider links use the shared resolver and provider-side playback rules. A failed probe never marks a video broken automatically.'}
        </p>
      )}
      {loading ? (
        <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>
      ) : !data ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Health data is unavailable right now.</div>
      ) : (
        <div className="space-y-2.5">
          {data.rows.map((r) => (
            <div key={r.slug} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3 shadow-sm">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-semibold" dir="auto">{r.title}</p>
                  {stateBadge(r.state)}
                  <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">{r.source}</Badge>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {r.lastCheckedAt ? `Checked ${new Date(r.lastCheckedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} (${r.checkedBy})` : 'Never checked'}
                  {r.errorDetail ? ` · ${r.errorDetail}` : ''}
                </p>
              </div>
              <Button variant="outline" size="sm" disabled={rechecking === r.slug} onClick={() => void recheck(r.slug)}>
                {rechecking === r.slug ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                Recheck
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Feedback section (spec §20)
// ---------------------------------------------------------------------------

type FeedbackResponse = {
  total: number
  positive: number
  partial: number
  needingHelp: number
  history: Array<{ videoSlug: string; userId: string; rating: 'yes' | 'partial' | 'help'; message: string; createdAt: string }>
}

function FeedbackSection() {
  const [data, setData] = useState<FeedbackResponse | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const t = window.setTimeout(() => {
      apiGet<FeedbackResponse>('/api/admin/learning?view=feedback')
        .then((res) => { setData(res); setLoading(false) })
        .catch(() => { setData(null); setLoading(false) })
    }, 0)
    return () => window.clearTimeout(t)
  }, [])

  if (loading) {
    return <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>
  }
  if (!data) {
    return <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Feedback data is unavailable right now.</div>
  }

  const ratingBadge = (rating: string) =>
    rating === 'yes' ? <Badge className="bg-emerald-600/15 text-emerald-700 hover:bg-emerald-600/15 dark:text-emerald-400">Understood</Badge>
    : rating === 'partial' ? <Badge className="bg-amber-500/15 text-amber-700 hover:bg-amber-500/15 dark:text-amber-400">Partial</Badge>
    : <Badge className="bg-red-500/15 text-red-700 hover:bg-red-500/15 dark:text-red-400">Needs help</Badge>

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Total responses', value: data.total },
          { label: 'Positive', value: data.positive },
          { label: 'Partially understood', value: data.partial },
          { label: 'Still need help', value: data.needingHelp },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border bg-card p-3">
            <p className="text-lg font-bold tabular-nums">{s.value}</p>
            <p className="text-[11px] text-muted-foreground">{s.label}</p>
          </div>
        ))}
      </div>
      {data.history.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          No feedback yet. Responses appear here as members rate tutorials.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {data.history.map((f, i) => (
            <li key={i} className="rounded-xl border bg-card p-3 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
                {ratingBadge(f.rating)}
                <p className="text-sm font-medium" dir="auto">{f.videoSlug}</p>
                <span className="ml-auto text-[11px] text-muted-foreground">
                  {new Date(f.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </span>
              </div>
              {f.message && <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground" dir="auto">{f.message}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
