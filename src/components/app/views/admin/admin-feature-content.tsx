'use client'

import { useEffect, useState } from 'react'
import { BookOpen, Megaphone, Plus, Trash2, Power, Loader2, Pencil, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { renderRichText } from '@/lib/rich-text'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { apiGet, apiJson } from '@/lib/api-client'
import { toast } from 'sonner'

type Item = { id: string; title: string; description?: string; video_url?: string; content?: string; media_url?: string | null; link_url?: string | null; is_active: boolean; created_at: string; icon?: string; display_order?: number }

export default function AdminFeatureContent() {
  const [kind, setKind] = useState<'tutorials' | 'statuses'>('tutorials')
  const [items, setItems] = useState<Item[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [content, setContent] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [mediaUrl, setMediaUrl] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [displayOrder, setDisplayOrder] = useState('0')
  const [iconName, setIconName] = useState('play-circle')

  const load = async () => { setLoading(true); try { const r = await apiGet<{items: Item[]}>(`/api/admin/feature-content?kind=${kind}`); setItems(r.items ?? []) } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not load content.') } finally { setLoading(false) } }
  useEffect(() => { void load() }, [kind])
  const create = async () => {
    if (saving) return
    setSaving(true)
    try {
      const payload = kind === 'tutorials' ? { kind, title, description, videoUrl, displayOrder: Number(displayOrder), icon: iconName } : { kind, title, content, linkUrl: linkUrl || undefined, mediaUrl: mediaUrl || undefined, expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined }
      if (editingId) await apiJson(`/api/admin/feature-content/${editingId}`, 'PATCH', { ...payload, kind })
      else await apiJson('/api/admin/feature-content', 'POST', payload)
      toast.success(editingId ? 'Changes saved.' : kind === 'tutorials' ? 'Tutorial published.' : 'Status published.')
      setTitle(''); setDescription(''); setVideoUrl(''); setContent(''); setLinkUrl(''); setExpiresAt(''); setMediaUrl(''); setEditingId(null); setDisplayOrder('0'); setIconName('play-circle'); await load()
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save.') } finally { setSaving(false) }
  }
  const edit = (item: Item) => {
    setEditingId(item.id); setTitle(item.title); setDescription(item.description ?? ''); setVideoUrl(item.video_url ?? ''); setContent(item.content ?? ''); setLinkUrl(item.link_url ?? ''); setMediaUrl(item.media_url ?? ''); setExpiresAt(''); setDisplayOrder(String(item.display_order ?? 0)); setIconName(item.icon ?? 'play-circle');
  }
  const cancelEdit = () => { setEditingId(null); setTitle(''); setDescription(''); setVideoUrl(''); setContent(''); setLinkUrl(''); setMediaUrl(''); setExpiresAt('') }
  const toggle = async (item: Item) => { try { await apiJson(`/api/admin/feature-content/${item.id}`, 'PATCH', { kind, isActive: !item.is_active }); await load() } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not update.') } }
  const remove = async (item: Item) => { if (!window.confirm(`Delete “${item.title}”?`)) return; try { await apiJson(`/api/admin/feature-content/${item.id}?kind=${kind}`, 'DELETE'); setItems(v => v.filter(x => x.id !== item.id)); toast.success('Deleted.') } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not delete.') } }

  return <div className="mx-auto max-w-4xl space-y-5 p-1">
    <div><h1 className="text-xl font-bold tracking-tight">Website Content</h1><p className="mt-1 text-sm text-muted-foreground">Manage feature tutorials and member-facing status updates.</p></div>
    <div className="flex gap-2 rounded-xl bg-muted p-1"><button onClick={() => { cancelEdit(); setKind('tutorials') }} className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${kind === 'tutorials' ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}><BookOpen className="h-4 w-4"/> Tutorials</button><button onClick={() => { cancelEdit(); setKind('statuses') }} className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium ${kind === 'statuses' ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}><Megaphone className="h-4 w-4"/> Status Updates</button></div>
    <section className="space-y-3 rounded-xl border bg-card p-4"><h2 className="text-sm font-semibold">Add {kind === 'tutorials' ? 'Tutorial' : 'Status Update'}</h2><div className="space-y-1.5"><Label>Title</Label><Input value={title} onChange={e => setTitle(e.target.value)} placeholder={kind === 'tutorials' ? 'How to explore posts' : 'Today’s work update'} maxLength={120}/></div>
      {kind === 'tutorials' ? <><div className="space-y-1.5"><Label>Short description</Label><Input value={description} onChange={e => setDescription(e.target.value)} placeholder="What will users learn?" maxLength={500}/></div><div className="grid gap-3 sm:grid-cols-2"><div className="space-y-1.5"><Label>Icon name</Label><Input value={iconName} onChange={e => setIconName(e.target.value)} placeholder="play-circle"/></div><div className="space-y-1.5"><Label>Display order</Label><Input type="number" value={displayOrder} onChange={e => setDisplayOrder(e.target.value)}/></div></div><div className="space-y-1.5"><Label>YouTube video URL</Label><Input type="url" value={videoUrl} onChange={e => setVideoUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." dir="ltr"/></div></> : <><div className="space-y-1.5"><Label>Announcement</Label><textarea value={content} onChange={e => setContent(e.target.value)} placeholder="Write a clear update for users..." maxLength={2000} rows={4} className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring"/></div><div className="space-y-1.5"><Label>Image or video URL (optional)</Label><Input type="url" value={mediaUrl} onChange={e => setMediaUrl(e.target.value)} placeholder="https://..." dir="ltr"/></div><div className="space-y-1.5"><Label>Related link (optional)</Label><Input type="url" value={linkUrl} onChange={e => setLinkUrl(e.target.value)} placeholder="https://..." dir="ltr"/></div><div className="space-y-1.5"><Label>Expiry (optional)</Label><Input type="datetime-local" value={expiresAt} onChange={e => setExpiresAt(e.target.value)}/></div></>}
      <div className="flex flex-wrap gap-2"><Button onClick={create} disabled={saving || !title.trim() || (kind === 'tutorials' ? !videoUrl.trim() : !content.trim())}><Plus className="mr-2 h-4 w-4"/>{saving ? 'Saving…' : editingId ? 'Save Changes' : 'Publish'}</Button>{editingId && <Button variant="outline" onClick={cancelEdit}><X className="mr-2 h-4 w-4"/>Cancel</Button>}</div>
    </section>
    <section className="space-y-2"><div className="flex items-center justify-between"><h2 className="text-sm font-semibold">Published content</h2><span className="text-xs text-muted-foreground">{items.length} items</span></div>{loading ? <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin"/></div> : items.length === 0 ? <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Nothing published yet.</p> : items.map(item => <article key={item.id} className="flex items-center gap-3 rounded-xl border bg-card p-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.title}</p><p className="mt-0.5 truncate text-xs text-muted-foreground">{kind === 'tutorials' ? item.video_url : renderRichText(item.content ?? '')}</p></div><Button size="icon" variant="ghost" aria-label="Edit" onClick={() => edit(item)}><Pencil className="h-4 w-4"/></Button><Button size="icon" variant="ghost" aria-label={item.is_active ? 'Deactivate' : 'Activate'} onClick={() => toggle(item)}><Power className={`h-4 w-4 ${item.is_active ? 'text-emerald-600' : 'text-muted-foreground'}`}/></Button><Button size="icon" variant="ghost" aria-label="Delete" onClick={() => remove(item)}><Trash2 className="h-4 w-4 text-destructive"/></Button></article>)}</section>
  </div>
}
