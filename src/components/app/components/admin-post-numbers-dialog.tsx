'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { PostDTO } from '@/lib/types'
import { apiGet, apiJson } from '@/lib/api-client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

export function AdminPostNumbersDialog({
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
  const [views, setViews] = useState('0')
  const [likes, setLikes] = useState('0')
  const [realViews, setRealViews] = useState(0)
  const [realLikes, setRealLikes] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open || !post) return
    let active = true
    setLoading(true)
    setLoadFailed(false)
    void apiGet<{ post: PostDTO }>(`/api/posts/${post.id}`)
      .then((result) => {
        if (!active) return
        const current = result.post
        const rv = current.viewsReal ?? current.viewsCount ?? 0
        const rl = current.likesReal ?? current.likesCount ?? 0
        setRealViews(rv)
        setRealLikes(rl)
        setViews(String(current.viewsCount ?? 0))
        setLikes(String(current.likesCount ?? 0))
      })
      .catch((error) => {
        if (active) {
          setLoadFailed(true)
          toast.error(error instanceof Error ? error.message : 'Could not load real engagement counts.')
        }
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [open, post?.id])

  const save = async () => {
    if (!post || saving || loading || loadFailed) return
    const desiredViews = Number(views)
    const desiredLikes = Number(likes)
    if (!Number.isSafeInteger(desiredViews) || desiredViews < 0 || !Number.isSafeInteger(desiredLikes) || desiredLikes < 0) {
      toast.error('Displayed counts must be non-negative whole numbers.')
      return
    }
    setSaving(true)
    try {
      const result = await apiJson<{ post: PostDTO }>(`/api/posts/${post.id}`, 'PATCH', {
        viewAdjustment: desiredViews - realViews,
        likeAdjustment: desiredLikes - realLikes,
      })
      onSaved(result.post)
      toast.success('Displayed numbers updated. Real member activity was not changed.')
      onOpenChange(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update displayed numbers.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Adjust displayed numbers</DialogTitle>
          <DialogDescription>These are display overrides. Real likes and views from members are preserved.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="admin-post-number-views">Displayed views</Label>
            <Input id="admin-post-number-views" type="number" min="0" step="1" value={views} onChange={(event) => setViews(event.target.value)} disabled={loading} />
            <p className="text-xs text-muted-foreground">Real views: {realViews.toLocaleString()}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="admin-post-number-likes">Displayed likes</Label>
            <Input id="admin-post-number-likes" type="number" min="0" step="1" value={likes} onChange={(event) => setLikes(event.target.value)} disabled={loading} />
            <p className="text-xs text-muted-foreground">Real likes: {realLikes.toLocaleString()}</p>
          </div>
          {loading ? <p className="text-xs text-muted-foreground" role="status">Loading current server counts…</p> : null}
          {loadFailed ? <p className="text-xs text-destructive" role="alert">Could not load server counts. Close and reopen the dialog before trying again.</p> : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button type="button" onClick={() => void save()} disabled={saving || loading || loadFailed}>{saving ? 'Saving…' : 'Save numbers'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
