'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  Image as ImageIcon,
  Link2,
  Loader2,
  Plus,
  Send,
  Type,
  Trash2,
  Upload,
  Video,
  Youtube,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { apiUpload, apiJson } from '@/lib/api-client'
import { parseYouTubeUrl } from '@/lib/youtube'
import { cn } from '@/lib/utils'
import type { StatusKindDTO } from '@/lib/types'

/**
 * Status publisher (spec §4.2) — the single dialog used by admins and
 * permitted members. Five sources:
 *   A. Device gallery upload (image / video) — via /api/upload post-media
 *   B. Existing platform media (typed-in storage URL validated server-side)
 *   C. YouTube link
 *   D. Text status (bg + alignment)
 *   E. External link
 * Plus caption, visibility, and optional custom expiry (default 24h).
 */

type Kind = 'image' | 'video' | 'youtube' | 'text' | 'link'

const TEXT_BGS = [
  '#0f172a', '#052e16', '#1c1917', '#312e81', '#7f1d1d', '#083344',
]

export function StatusPublisher({
  open,
  onClose,
  onPublished,
}: {
  open: boolean
  onClose: () => void
  onPublished: () => void
}) {
  const [kind, setKind] = useState<Kind>('image')
  const [caption, setCaption] = useState('')
  const [visibility, setVisibility] = useState<'public' | 'members'>('public')
  const [expiresInH, setExpiresInH] = useState<number | null>(null)

  // Upload state
  const [mediaUrl, setMediaUrl] = useState('')
  const [mimeType, setMimeType] = useState('')
  const [fileSize, setFileSize] = useState(0)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const [galleryUrl, setGalleryUrl] = useState('')
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  // YouTube state
  const [youtubeUrl, setYoutubeUrl] = useState('')

  // Text state
  const [text, setText] = useState('')
  const [textAlign, setTextAlign] = useState<'left' | 'center' | 'right'>('center')
  const [textBg, setTextBg] = useState(TEXT_BGS[0])

  // Link state
  const [linkUrl, setLinkUrl] = useState('')
  const [linkTitle, setLinkTitle] = useState('')
  const [linkDesc, setLinkDesc] = useState('')

  const [publishing, setPublishing] = useState(false)

  // NOTE: no reset-on-open effect is needed — every caller mounts this
  // dialog conditionally ({open && <StatusPublisher …/>}), so state is fresh
  // on each open.

  // Live YouTube preview (derived — recomputed on render, no effect).
  const ytPreview =
    kind !== 'youtube'
      ? null
      : (() => {
          const parsed = parseYouTubeUrl(youtubeUrl)
          return parsed ? parsed.thumbnailUrl : youtubeUrl.trim() ? 'invalid' : null
        })()

  const onPickFile = async (fileList: FileList | null) => {
    const file = fileList?.[0]
    if (!file) return
    const isImage = file.type.startsWith('image/')
    const isVideo = file.type.startsWith('video/')
    if (!isImage && !isVideo) {
      toast.error('Only image or video files can be a status.')
      return
    }
    setUploading(true)
    setProgress(0)
    try {
      const uploaded = await apiUpload('/api/upload', file, 'post-media', (pct) => setProgress(pct))
      setMediaUrl(uploaded.url)
      setMimeType(uploaded.mimeType)
      setFileSize(uploaded.fileSize)
      setKind(isImage ? 'image' : 'video')
      toast.success('File ready — add a caption and publish.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.')
    } finally {
      setUploading(false)
    }
  }

  const valid =
    kind === 'image' || kind === 'video'
      ? mediaUrl.startsWith('http') || /^https?:\/\//.test(galleryUrl.trim())
      : kind === 'youtube'
        ? !!parseYouTubeUrl(youtubeUrl)
        : kind === 'text'
          ? text.trim().length > 0 && text.trim().length <= 700
          : /^https?:\/\//.test(linkUrl.trim())

  const publish = async () => {
    if (publishing || !valid) return
    setPublishing(true)
    try {
      const body: Record<string, unknown> = {
        kind,
        caption: caption.trim() || null,
        visibility,
        ...(expiresInH ? { expiresInH } : {}),
      }
      if (kind === 'image' || kind === 'video') {
        if (mediaUrl.startsWith('http')) {
          body.mediaUrl = mediaUrl
          body.mimeType = mimeType
          body.fileSize = fileSize
        } else {
          body.mediaUrl = galleryUrl.trim()
          body.mimeType = kind === 'image' ? 'image/*' : 'video/*'
        }
      } else if (kind === 'youtube') {
        body.youtubeUrl = youtubeUrl.trim()
      } else if (kind === 'text') {
        body.text = text.trim()
        body.textAlign = textAlign
        body.textBg = textBg
      } else if (kind === 'link') {
        body.linkUrl = linkUrl.trim()
        body.linkTitle = linkTitle.trim() || null
        body.linkDesc = linkDesc.trim() || null
      }
      await apiJson('/api/statuses/publish', 'POST', body)
      toast.success('Status published — visible for ' + (expiresInH ? `${expiresInH}h` : '24 hours') + '.')
      onPublished()
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not publish the status.')
    } finally {
      setPublishing(false)
    }
  }

  const KIND_TABS: Array<{ id: Kind; label: string; icon: typeof ImageIcon }> = [
    { id: 'image', label: 'Photo', icon: ImageIcon },
    { id: 'video', label: 'Video', icon: Video },
    { id: 'youtube', label: 'YouTube', icon: Youtube },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'link', label: 'Link', icon: Link2 },
  ]

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Publish a status</DialogTitle>
          <DialogDescription>
            Statuses disappear automatically 24 hours after publishing (or your custom expiry).
          </DialogDescription>
        </DialogHeader>

        {/* Kind tabs */}
        <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Status type">
          {KIND_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={kind === t.id}
              onClick={() => setKind(t.id)}
              className={cn(
                'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors',
                kind === t.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground',
              )}
            >
              <t.icon className="h-3.5 w-3.5" aria-hidden="true" />
              {t.label}
            </button>
          ))}
        </div>

        {(kind === 'image' || kind === 'video') && (
          <div className="space-y-3">
            <div className="rounded-xl border border-dashed p-4">
              <input
                ref={fileInputRef}
                type="file"
                accept={kind === 'image' ? 'image/*' : 'video/*'}
                className="hidden"
                onChange={(e) => void onPickFile(e.target.files)}
              />
              {mediaUrl ? (
                <div className="space-y-3">
                  <div className="overflow-hidden rounded-lg bg-muted">
                    {kind === 'image' ? (
                       
                      <img src={mediaUrl} alt="Status preview" className="max-h-64 w-full object-contain" />
                    ) : (
                      <video src={mediaUrl} controls playsInline className="block max-h-64 w-full max-w-full object-contain" />
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Uploaded ✓</span>
                    <button
                      type="button"
                      onClick={() => {
                        setMediaUrl('')
                        setMimeType('')
                        setFileSize(0)
                      }}
                      className="inline-flex items-center gap-1 text-destructive hover:underline"
                    >
                      <Trash2 className="h-3 w-3" /> Remove
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="flex w-full flex-col items-center gap-2 py-6 text-muted-foreground transition hover:text-foreground"
                >
                  {uploading ? (
                    <>
                      <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
                      <span className="text-sm">Uploading… {progress}%</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-7 w-7" aria-hidden="true" />
                      <span className="text-sm font-medium">
                        Select {kind === 'image' ? 'a photo' : 'a video'} from your device
                      </span>
                      <span className="text-xs">{kind === 'image' ? 'JPG, PNG, WebP, GIF · up to 10–15 MB' : 'MP4, WebM, MOV · up to 100 MB'}</span>
                    </>
                  )}
                </button>
              )}
              {uploading && (
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} />
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="status-gallery-url" className="text-xs text-muted-foreground">
                Or paste an existing Muxamil media URL (from the website gallery)
              </Label>
              <Input
                id="status-gallery-url"
                value={galleryUrl}
                onChange={(e) => setGalleryUrl(e.target.value)}
                placeholder="https://…supabase.co/storage/v1/object/public/…"
                dir="ltr"
                className="h-9 text-xs"
              />
            </div>
          </div>
        )}

        {kind === 'youtube' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="status-yt">YouTube link</Label>
              <Input
                id="status-yt"
                value={youtubeUrl}
                onChange={(e) => setYoutubeUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=… or https://youtu.be/…"
                dir="ltr"
              />
              {youtubeUrl.trim() && ytPreview === 'invalid' && (
                <p className="text-xs text-destructive">
                  Not a valid YouTube link. Supported: watch?v=, youtu.be, /embed/, /shorts/.
                </p>
              )}
            </div>
            {ytPreview && ytPreview !== 'invalid' && (
              <div className="overflow-hidden rounded-xl border">
                <div className="relative aspect-video bg-black">
                  { }
                  <img src={ytPreview} alt="YouTube preview" className="h-full w-full object-cover opacity-90" />
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600 text-white shadow-lg">
                      <Youtube className="h-6 w-6" aria-hidden="true" />
                    </span>
                  </span>
                </div>
                <p className="bg-muted px-3 py-2 text-xs text-muted-foreground">
                  Plays inside the Muxamil status viewer via the official YouTube player.
                </p>
              </div>
            )}
          </div>
        )}

        {kind === 'text' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="status-text">Text</Label>
              <Textarea
                id="status-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Share a quick update…"
                dir="auto"
                rows={4}
                maxLength={700}
              />
              <p className="text-right text-xs text-muted-foreground">{text.length}/700</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Background</Label>
              <div className="flex gap-2">
                {TEXT_BGS.map((bg) => (
                  <button
                    key={bg}
                    type="button"
                    onClick={() => setTextBg(bg)}
                    aria-label={`Background ${bg}`}
                    aria-pressed={textBg === bg}
                    className={cn(
                      'h-8 w-8 rounded-lg border-2 transition',
                      textBg === bg ? 'border-primary scale-105' : 'border-transparent hover:scale-105',
                    )}
                    style={{ backgroundColor: bg }}
                  />
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Alignment</Label>
              <div className="flex gap-1.5">
                {(['left', 'center', 'right'] as const).map((a) => (
                  <button
                    key={a}
                    type="button"
                    onClick={() => setTextAlign(a)}
                    aria-pressed={textAlign === a}
                    className={cn(
                      'h-8 rounded-lg border px-3 text-xs font-medium capitalize transition',
                      textAlign === a ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground',
                    )}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {kind === 'link' && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="status-link">Link URL</Label>
              <Input
                id="status-link"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://example.com/page"
                dir="ltr"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="status-link-title">Title (optional)</Label>
              <Input id="status-link-title" value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} maxLength={120} dir="auto" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="status-link-desc">Description (optional)</Label>
              <Textarea
                id="status-link-desc"
                value={linkDesc}
                onChange={(e) => setLinkDesc(e.target.value)}
                rows={2}
                maxLength={300}
                dir="auto"
              />
            </div>
          </div>
        )}

        {/* Common fields */}
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="status-caption">Caption (optional)</Label>
            <Input
              id="status-caption"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Add a caption…"
              maxLength={300}
              dir="auto"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="status-visibility" className="text-xs">Visibility</Label>
              <select
                id="status-visibility"
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'members')}
                className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="public">Public — everyone</option>
                <option value="members">Members only</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="status-expiry" className="text-xs">Expires after</Label>
              <select
                id="status-expiry"
                value={expiresInH ?? ''}
                onChange={(e) => setExpiresInH(e.target.value ? Number(e.target.value) : null)}
                className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"
              >
                <option value="">24 hours (default)</option>
                <option value="48">48 hours</option>
                <option value="72">3 days</option>
                <option value="168">7 days</option>
              </select>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={publishing}>
            Cancel
          </Button>
          <Button onClick={() => void publish()} disabled={!valid || publishing || uploading}>
            {publishing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="mr-2 h-4 w-4" aria-hidden="true" />}
            {publishing ? 'Publishing…' : 'Publish status'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
