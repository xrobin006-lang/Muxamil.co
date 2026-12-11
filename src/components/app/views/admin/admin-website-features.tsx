'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  ArrowLeft,
  BadgeCheck,
  ChevronRight,
  Clock3,
  Eye,
  Film,
  ListVideo,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  Star,
  Trash2,
  Upload,
  Video,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { apiGet, apiJson, apiUpload } from '@/lib/api-client'
import { parseYouTubeUrl } from '@/lib/youtube'
import { cn } from '@/lib/utils'
import type { WfCategoryDTO, WfVideoDTO } from '@/lib/types'

/**
 * Admin → Website Features Management (spec §5.6/§5.7/§9.3).
 *
 * Two tabs:
 *   • Videos — searchable list (thumbnail, title, category, status,
 *     featured, views, updated) + full add/edit dialog with live YouTube
 *     preview, thumbnail upload, written content, chapters, drafts,
 *     publish/unpublish, featured marking, ordering.
 *   • Categories — create/edit/delete with icons, order, publish state.
 */

type AdminResponse = {
  videos: Array<WfVideoDTO & { thumbnailUrl: string | null }>
  categories: WfCategoryDTO[]
  featuredSlug: string | null
}

type StepDraft = { title: string; body: string }
type NoteDraft = string
type LinkDraft = { label: string; url: string }
type ChapterDraft = { title: string; timestamp: string }

type VideoFormDraft = {
  title: string
  youtubeUrl: string
  shortDescription: string
  fullDescription: string
  categorySlug: string
  thumbnailUrl: string
  creatorName: string
  creatorLogoUrl: string
  durationText: string
  isFeatured: boolean
  status: 'published' | 'draft'
  displayOrder: number
  steps: StepDraft[]
  notes: NoteDraft[]
  links: LinkDraft[]
  chapters: ChapterDraft[]
}

const EMPTY_FORM: VideoFormDraft = {
  title: '',
  youtubeUrl: '',
  shortDescription: '',
  fullDescription: '',
  categorySlug: '',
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
}

const CATEGORY_ICONS = [
  'rocket', 'message-circle', 'briefcase', 'compass', 'shopping-cart', 'user',
  'newspaper', 'settings', 'search', 'lightbulb', 'users', 'video', 'star',
  'book-open', 'smartphone', 'help-circle', 'shield', 'zap',
]

export default function AdminWebsiteFeatures() {
  const [tab, setTab] = useState<'videos' | 'categories'>('videos')
  const [data, setData] = useState<AdminResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all')

  // Video editor
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<VideoFormDraft>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [thumbUploading, setThumbUploading] = useState(false)
  const [logoUploading, setLogoUploading] = useState(false)
  const thumbInputRef = useRef<HTMLInputElement | null>(null)
  const logoInputRef = useRef<HTMLInputElement | null>(null)
  const [deleteVideoSlug, setDeleteVideoSlug] = useState<string | null>(null)
  const [deletingVideo, setDeletingVideo] = useState(false)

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
    // Initial load via a macrotask so the effect body stays render-safe
    // (all state transitions happen after the async boundary).
    const t = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(t)
  }, [load])

  const ytPreview = useMemo(() => {
    if (!form.youtubeUrl.trim()) return null
    return parseYouTubeUrl(form.youtubeUrl)
  }, [form.youtubeUrl])

  const filteredVideos = useMemo(() => {
    let list = data?.videos ?? []
    if (statusFilter !== 'all') list = list.filter((v) => v.status === statusFilter)
    const q = search.trim().toLowerCase()
    if (q) list = list.filter((v) => v.title.toLowerCase().includes(q) || v.shortDescription.toLowerCase().includes(q))
    return list
  }, [data, search, statusFilter])

  // ---- Video form actions --------------------------------------------------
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
      shortDescription: v.shortDescription,
      fullDescription: v.fullDescription,
      categorySlug: v.categorySlug ?? '',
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
    })
    setEditorOpen(true)
  }

  const saveVideo = async (asStatus: 'published' | 'draft') => {
    if (saving) return
    if (form.title.trim().length < 3) {
      toast.error('Title must be at least 3 characters.')
      return
    }
    if (!parseYouTubeUrl(form.youtubeUrl)) {
      toast.error('Enter a valid YouTube link.')
      return
    }
    setSaving(true)
    try {
      const body = {
        kind: 'video' as const,
        ...(editingId ? { id: editingId } : {}),
        input: {
          title: form.title.trim(),
          youtubeUrl: form.youtubeUrl.trim(),
          shortDescription: form.shortDescription,
          fullDescription: form.fullDescription,
          categorySlug: form.categorySlug || null,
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
        },
      }
      await apiJson('/api/admin/website-features', editingId ? 'PATCH' : 'POST', body)
      toast.success(editingId ? 'Video updated.' : asStatus === 'draft' ? 'Draft saved — private until published.' : 'Video published.')
      setEditorOpen(false)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save the video.')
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
      toast.success('Video deleted.')
      setDeleteVideoSlug(null)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete.')
    } finally {
      setDeletingVideo(false)
    }
  }

  const uploadImage = async (
    file: File,
    onDone: (url: string) => void,
    setBusy: (b: boolean) => void,
  ) => {
    setBusy(true)
    try {
      const uploaded = await apiUpload('/api/upload', file, 'post-media')
      onDone(uploaded.url)
      toast.success('Image uploaded.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.')
    } finally {
      setBusy(false)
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
      toast.success('Category deleted. Its videos keep running without a category.')
      setDeleteCatSlug(null)
      await load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete.')
    } finally {
      setDeletingCat(false)
    }
  }

  const formValid = form.title.trim().length >= 3 && !!ytPreview

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Website Features Management</h2>
          <p className="text-sm text-muted-foreground">
            Video guides are hosted on YouTube and embedded with the official player — no video files are stored.
          </p>
        </div>
        {tab === 'videos' ? (
          <Button size="sm" onClick={openCreate}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Add video
          </Button>
        ) : (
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
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-1.5" role="tablist" aria-label="Learning Hub sections">
        {(
          [
            { id: 'videos' as const, label: `Videos (${data?.videos.length ?? 0})`, icon: Video },
            { id: 'categories' as const, label: `Categories (${data?.categories.length ?? 0})`, icon: ListVideo },
          ]
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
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
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search videos…" className="h-9 pl-9" aria-label="Search videos" />
            </div>
            <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label="Filter by status">
              {(['all', 'published', 'draft'] as const).map((s) => (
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
              No videos {statusFilter !== 'all' || search ? 'match your filters' : 'yet — add your first video guide'}.
            </div>
          ) : (
            <ul className="space-y-3">
              {filteredVideos.map((v) => (
                <li key={v.id} className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-sm">
                  <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-lg bg-muted">
                    { }
                    <img
                      src={v.thumbnailUrl || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`}
                      alt=""
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-semibold" dir="auto">{v.title}</p>
                      {v.status === 'draft' ? (
                        <Badge variant="outline" className="h-5 px-1.5 text-[10px]">draft</Badge>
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
                    </div>
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Eye className="h-3 w-3" aria-hidden="true" />
                        {v.views ?? 0} views
                      </span>
                      <span>·</span>
                      <span>updated {new Date(v.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>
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
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      title={v.status === 'published' ? 'Unpublish (keep as draft)' : 'Publish'}
                      aria-label={v.status === 'published' ? 'Unpublish' : 'Publish'}
                      onClick={() =>
                        void quickPatch(
                          { kind: 'video', id: v.id, input: { title: v.title, youtubeUrl: v.youtubeUrl, status: v.status === 'published' ? 'draft' : 'published' } },
                          v.status === 'published' ? 'Video unpublished.' : 'Video published.',
                        )
                      }
                    >
                      {v.status === 'published' ? <Eye className="h-4 w-4" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      title={data?.featuredSlug === v.slug ? 'Remove from library feature' : 'Set as library feature'}
                      aria-label="Toggle featured"
                      onClick={() => void quickPatch({ kind: 'featured', slug: data?.featuredSlug === v.slug ? null : v.slug }, data?.featuredSlug === v.slug ? 'Removed from featured.' : 'Set as the featured guide.')}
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
              ))}
            </ul>
          )}
        </>
      ) : (
        /* Categories tab */
        <ul className="space-y-2.5">
          {(data?.categories ?? []).map((c) => (
            <li key={c.id} className="flex items-center gap-3 rounded-xl border bg-card p-3 shadow-sm">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-sm font-semibold" dir="auto">{c.name}</p>
                  {!c.isPublished && <Badge variant="outline" className="h-5 px-1.5 text-[10px]">hidden</Badge>}
                  <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">{c.videoCount ?? 0} videos</Badge>
                </div>
                {c.description && <p className="mt-0.5 truncate text-xs text-muted-foreground" dir="auto">{c.description}</p>}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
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
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label="Edit category"
                title="Edit"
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
      )}

      {/* ---------- Video editor dialog ---------- */}
      <Dialog open={editorOpen} onOpenChange={(o) => !o && setEditorOpen(false)}>
        <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Edit video' : 'Add video'}</DialogTitle>
            <DialogDescription>
              Paste a YouTube link — the guide is embedded with the official YouTube player. Video files are never uploaded.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="wf-title">Title *</Label>
                <Input id="wf-title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} maxLength={120} dir="auto" />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="wf-yt">YouTube URL *</Label>
                <Input id="wf-yt" value={form.youtubeUrl} onChange={(e) => setForm((f) => ({ ...f, youtubeUrl: e.target.value }))} placeholder="https://www.youtube.com/watch?v=…" dir="ltr" />
                {form.youtubeUrl.trim() && !ytPreview && (
                  <p className="text-xs text-destructive">Not a valid YouTube link (watch, youtu.be, embed or shorts).</p>
                )}
              </div>
            </div>

            {/* Live preview */}
            {ytPreview && (
              <div className="overflow-hidden rounded-xl border">
                <div className="relative aspect-video bg-black">
                  { }
                  <img src={ytPreview.thumbnailUrl} alt="" className="h-full w-full object-cover opacity-90" />
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600/95 text-white shadow-xl">
                      <Film className="h-6 w-6" aria-hidden="true" />
                    </span>
                  </span>
                </div>
                <p className="flex items-center gap-2 bg-muted px-3 py-2 text-xs text-muted-foreground">
                  <BadgeCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  Valid YouTube link — video ID {ytPreview.videoId}
                </p>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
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
                    <option key={c.id} value={c.slug}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wf-duration">Duration (display, e.g. 6:32)</Label>
                <Input id="wf-duration" value={form.durationText} onChange={(e) => setForm((f) => ({ ...f, durationText: e.target.value }))} maxLength={12} dir="ltr" />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wf-short">Short description</Label>
              <Input id="wf-short" value={form.shortDescription} onChange={(e) => setForm((f) => ({ ...f, shortDescription: e.target.value }))} maxLength={200} dir="auto" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wf-full">Full description</Label>
              <Textarea id="wf-full" value={form.fullDescription} onChange={(e) => setForm((f) => ({ ...f, fullDescription: e.target.value }))} rows={4} maxLength={6000} dir="auto" />
            </div>

            {/* Thumbnail */}
            <div className="space-y-1.5">
              <Label>Custom thumbnail</Label>
              <input ref={thumbInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void uploadImage(file, (url) => setForm((f) => ({ ...f, thumbnailUrl: url })), setThumbUploading)
                e.target.value = ''
              }} />
              <div className="flex items-center gap-3">
                <div className="h-16 w-28 shrink-0 overflow-hidden rounded-lg border bg-muted">
                  {form.thumbnailUrl ? (
                     
                    <img src={form.thumbnailUrl} alt="" className="h-full w-full object-cover" />
                  ) : ytPreview ? (
                     
                    <img src={ytPreview.thumbnailUrl} alt="" className="h-full w-full object-cover opacity-70" />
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
                        Use YouTube's
                      </Button>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {form.thumbnailUrl ? 'Custom thumbnail in use.' : 'Defaults to the official YouTube thumbnail.'}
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
                  {form.creatorLogoUrl ? (
                     
                    <img src={form.creatorLogoUrl} alt="" className="h-9 w-9 rounded-full border object-cover" />
                  ) : null}
                  <Button type="button" variant="outline" size="sm" disabled={logoUploading} onClick={() => logoInputRef.current?.click()}>
                    {logoUploading ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />}
                    Upload logo
                  </Button>
                </div>
              </div>
            </div>

            {/* Chapters */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Chapters &amp; timestamps</Label>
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

            {/* Options */}
            <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="wf-featured" className="text-xs">Featured badge</Label>
                <Switch id="wf-featured" checked={form.isFeatured} onCheckedChange={(v) => setForm((f) => ({ ...f, isFeatured: v }))} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="wf-order" className="text-xs">Display order</Label>
                <Input
                  id="wf-order"
                  type="number"
                  min={0}
                  max={999}
                  value={form.displayOrder}
                  onChange={(e) => setForm((f) => ({ ...f, displayOrder: Number(e.target.value) || 0 }))}
                  className="h-8 w-20"
                />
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
            <DialogDescription>Categories organize the video guides. Only published categories appear publicly.</DialogDescription>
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
                id="cat-order"
                type="number"
                min={0}
                max={999}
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
            <DialogTitle>Delete this video?</DialogTitle>
            <DialogDescription>The guide is removed from the library. The YouTube video itself is untouched.</DialogDescription>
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
            <DialogDescription>Videos in this category keep running — they just lose the category label.</DialogDescription>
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
