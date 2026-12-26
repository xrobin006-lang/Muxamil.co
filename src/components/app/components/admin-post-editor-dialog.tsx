'use client'

import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { toast } from 'sonner'
import type { AttachmentDTO, CategoryDTO, PostDTO } from '@/lib/types'
import { apiGet, apiJson, apiUpload } from '@/lib/api-client'
import { parseSocialVideo } from '@/lib/social-video'
import { VideoThumbnailPicker } from './video-thumbnail-picker'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

type EditableAttachment = {
  id: string
  fileName: string
  url: string
  mimeType: string
  fileSize: number
  fileType: AttachmentDTO['fileType']
}

type UploadedDescriptor = {
  url: string
  fileName: string
  mimeType: string
  fileSize: number
  fileType: string
}

type CtaDraft = { key: string; label: string; url: string }
type StatusChoice = 'keep' | 'publish' | 'draft' | 'schedule'

const MAX_ATTACHMENTS = 12
const MAX_CTA = 4
const MAX_TITLE = 120
const MAX_CONTENT = 8000

function validHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function localDateTime(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function attachmentType(file: File): AttachmentDTO['fileType'] | null {
  const mime = file.type.toLowerCase().split(';')[0]
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (mime === 'application/pdf') return 'pdf'
  return null
}

export function AdminPostEditorDialog({
  post,
  open,
  onOpenChange,
  onSaved,
}: {
  post: PostDTO | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: (post: PostDTO) => void
}) {
  const [categories, setCategories] = useState<CategoryDTO[]>([])
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [thumbnailUrl, setThumbnailUrl] = useState('')
  const [categoryId, setCategoryId] = useState('none')
  const [isPinned, setIsPinned] = useState(false)
  const [attachments, setAttachments] = useState<EditableAttachment[]>([])
  const [ctas, setCtas] = useState<CtaDraft[]>([])
  const [statusChoice, setStatusChoice] = useState<StatusChoice>('keep')
  const [scheduledAt, setScheduledAt] = useState('')
  const [loadingCategories, setLoadingCategories] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  const postSnapshot = useMemo(() => post, [post?.id, post?.updatedAt])

  useEffect(() => {
    if (!open || !postSnapshot) return
    setTitle(postSnapshot.title ?? '')
    setContent(postSnapshot.content ?? '')
    setLinkUrl(postSnapshot.linkUrl ?? '')
    setVideoUrl(postSnapshot.videoLink?.url ?? '')
    setThumbnailUrl(postSnapshot.videoLink?.thumbnailUrl ?? '')
    setCategoryId(postSnapshot.category?.id ?? 'none')
    setIsPinned(!!postSnapshot.isPinned)
    setAttachments((postSnapshot.attachments ?? []).flatMap((item) => item.url ? [{
      id: item.id || newKey(),
      fileName: item.fileName,
      url: item.url,
      mimeType: item.mimeType || 'application/octet-stream',
      fileSize: item.fileSize || 0,
      fileType: item.fileType,
    }] : []))
    setCtas((postSnapshot.ctaButtons ?? []).map((item) => ({ key: newKey(), label: item.label, url: item.url })))
    setStatusChoice('keep')
    setScheduledAt(postSnapshot.status === 'scheduled' ? localDateTime(postSnapshot.publishedAt) : '')
    setLoadingCategories(true)
    void apiGet<{ categories?: CategoryDTO[] } | CategoryDTO[]>('/api/categories')
      .then((result) => {
        const rows = Array.isArray(result) ? result : result.categories ?? []
        setCategories(rows)
      })
      .catch(() => setCategories(postSnapshot.category ? [postSnapshot.category as CategoryDTO] : []))
      .finally(() => setLoadingCategories(false))
  }, [open, postSnapshot])

  const updateCta = (key: string, patch: Partial<CtaDraft>) => {
    setCtas((current) => current.map((item) => item.key === key ? { ...item, ...patch } : item))
  }

  const uploadFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!selected.length) return
    if (attachments.length + selected.length > MAX_ATTACHMENTS) {
      toast.error(`A post can have at most ${MAX_ATTACHMENTS} attachments.`)
      return
    }

    setUploading(true)
    try {
      const next: EditableAttachment[] = []
      for (const file of selected) {
        const kind = attachmentType(file)
        if (!kind) throw new Error(`Unsupported attachment type: ${file.name}`)
        const uploaded = await apiUpload('/api/upload', file, 'post-media') as UploadedDescriptor
        if (!uploaded?.url) throw new Error(`Upload did not return a URL for ${file.name}.`)
        next.push({
          id: newKey(),
          fileName: uploaded.fileName || file.name,
          url: uploaded.url,
          mimeType: uploaded.mimeType || file.type,
          fileSize: uploaded.fileSize || file.size,
          fileType: (uploaded.fileType || kind) as AttachmentDTO['fileType'],
        })
      }
      setAttachments((current) => [...current, ...next])
      toast.success(`${next.length} attachment${next.length === 1 ? '' : 's'} uploaded.`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Attachment upload failed.')
    } finally {
      setUploading(false)
    }
  }

  const save = async () => {
    if (!post || saving || uploading) return
    const cleanTitle = title.trim()
    const cleanContent = content.trim()
    const cleanLink = linkUrl.trim()
    const cleanVideo = videoUrl.trim()
    if (cleanTitle.length < 3 || cleanTitle.length > MAX_TITLE) {
      toast.error('Title must be between 3 and 120 characters.')
      return
    }
    if ((!cleanContent && attachments.length === 0 && !cleanVideo) || cleanContent.length > MAX_CONTENT) {
      toast.error('Add post text, a video URL or at least one attachment; content must be within 8,000 characters.')
      return
    }
    if (cleanLink && !validHttpUrl(cleanLink)) {
      toast.error('The post link must be a valid http(s) URL.')
      return
    }
    if (cleanVideo && !parseSocialVideo(cleanVideo)) {
      toast.error('Unsupported video URL. Use a supported video platform or direct video URL.')
      return
    }
    if (ctas.length > MAX_CTA || ctas.some((item) => {
      const label = item.label.trim()
      const url = item.url.trim()
      return (label || url) && (!label || label.length > 60 || !validHttpUrl(url))
    })) {
      toast.error('Each CTA needs a label (1–60 characters) and a valid http(s) URL; maximum 4.')
      return
    }
    if (statusChoice === 'schedule' && (!scheduledAt || new Date(scheduledAt).getTime() <= Date.now())) {
      toast.error('Choose a future date and time.')
      return
    }

    setSaving(true)
    try {
      const body: Record<string, unknown> = {
        title: cleanTitle,
        content: cleanContent,
        linkUrl: cleanLink || null,
        categoryId: categoryId === 'none' ? null : categoryId,
        isPinned,
        videoLink: cleanVideo ? { url: cleanVideo, thumbnailUrl: thumbnailUrl.trim() || null } : null,
        attachments: attachments.map((item) => ({
          url: item.url,
          fileName: item.fileName,
          mimeType: item.mimeType,
          fileSize: item.fileSize,
          fileType: item.fileType === 'link' ? 'document' : item.fileType,
        })),
        ctaButtons: ctas.filter((item) => item.label.trim() || item.url.trim()).map((item) => ({
          label: item.label.trim(),
          url: item.url.trim(),
        })),
      }
      if (statusChoice === 'publish') body.status = 'published'
      if (statusChoice === 'draft') body.status = 'draft'
      if (statusChoice === 'schedule') {
        body.status = 'scheduled'
        body.publishedAt = new Date(scheduledAt).toISOString()
      }
      const result = await apiJson<{ post: PostDTO }>(`/api/posts/${post.id}`, 'PATCH', body)
      onSaved(result.post)
      toast.success('Post updated successfully.')
      onOpenChange(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update this post.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && !uploading && onOpenChange(next)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit official post</DialogTitle>
          <DialogDescription>Update text, media, video, thumbnail, category, CTA buttons and publishing status.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-post-edit-title">Title</Label>
            <Input id="admin-post-edit-title" value={title} maxLength={MAX_TITLE} onChange={(event) => setTitle(event.target.value)} />
            <p className="text-right text-xs text-muted-foreground">{title.length}/{MAX_TITLE}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="admin-post-edit-content">Content</Label>
            <Textarea id="admin-post-edit-content" value={content} maxLength={MAX_CONTENT} rows={6} onChange={(event) => setContent(event.target.value)} className="resize-y" />
            <p className="text-right text-xs text-muted-foreground">{content.length}/{MAX_CONTENT}</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="admin-post-edit-category">Category</Label>
              <select id="admin-post-edit-category" value={categoryId} onChange={(event) => setCategoryId(event.target.value)} disabled={loadingCategories} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                <option value="none">No category</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </div>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <input type="checkbox" checked={isPinned} onChange={(event) => setIsPinned(event.target.checked)} />
              Pin to the top
            </label>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="admin-post-edit-link">Post link</Label>
            <Input id="admin-post-edit-link" type="url" value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} placeholder="https://example.com" dir="ltr" />
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <Label htmlFor="admin-post-edit-video">Video URL</Label>
            <Input id="admin-post-edit-video" type="url" value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} placeholder="Paste a supported video URL" dir="ltr" />
            <div className="flex flex-wrap items-center gap-3">
              <VideoThumbnailPicker value={thumbnailUrl} onChange={setThumbnailUrl} />
              {thumbnailUrl ? <Button type="button" size="sm" variant="ghost" onClick={() => setThumbnailUrl('')}>Remove thumbnail</Button> : null}
            </div>
            {thumbnailUrl ? <img src={thumbnailUrl} alt="Selected video thumbnail" className="max-h-36 rounded-lg border object-contain" /> : null}
            <p className="text-xs text-muted-foreground">Leave the video URL empty to remove the existing social-video embed.</p>
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>Attachments ({attachments.length}/{MAX_ATTACHMENTS})</Label>
              <Input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/mp3,audio/wav,audio/ogg,audio/mp4,audio/x-m4a,audio/webm,application/pdf" onChange={uploadFiles} disabled={uploading || attachments.length >= MAX_ATTACHMENTS} className="max-w-xs" />
            </div>
            {uploading ? <p className="text-xs text-muted-foreground" role="status">Uploading attachments…</p> : null}
            {attachments.length === 0 ? <p className="text-xs text-muted-foreground">No attachments. Removing an attachment detaches it from this post; storage cleanup is not performed here to protect shared files.</p> : (
              <div className="space-y-2">
                {attachments.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 rounded-md bg-muted/50 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.fileName}</p>
                      <p className="text-xs text-muted-foreground">{item.fileType} · {Math.max(1, Math.round(item.fileSize / 1024))} KB</p>
                    </div>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setAttachments((current) => current.filter((entry) => entry.id !== item.id))}>Remove</Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2">
              <Label>CTA buttons ({ctas.length}/{MAX_CTA})</Label>
              <Button type="button" variant="outline" size="sm" disabled={ctas.length >= MAX_CTA} onClick={() => setCtas((current) => [...current, { key: newKey(), label: '', url: '' }])}>Add button</Button>
            </div>
            {ctas.map((item, index) => (
              <div key={item.key} className="grid gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
                <Input value={item.label} maxLength={60} placeholder={`Button ${index + 1} label`} onChange={(event) => updateCta(item.key, { label: event.target.value })} />
                <Input value={item.url} type="url" placeholder="https://example.com" dir="ltr" onChange={(event) => updateCta(item.key, { url: event.target.value })} />
                <Button type="button" variant="ghost" size="sm" onClick={() => setCtas((current) => current.filter((entry) => entry.key !== item.key))}>Remove</Button>
              </div>
            ))}
          </div>

          <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
            <Label htmlFor="admin-post-edit-status">Publishing status</Label>
            <select id="admin-post-edit-status" value={statusChoice} onChange={(event) => setStatusChoice(event.target.value as StatusChoice)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="keep">Keep current status</option>
              <option value="publish">Publish now</option>
              <option value="draft">Save as draft / unpublish</option>
              <option value="schedule">Schedule</option>
            </select>
            {statusChoice === 'schedule' ? <div className="space-y-1.5"><Label htmlFor="admin-post-edit-schedule">Publish at (local time)</Label><Input id="admin-post-edit-schedule" type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} /></div> : null}
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving || uploading}>Cancel</Button>
          <Button type="button" onClick={() => void save()} disabled={saving || uploading}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
