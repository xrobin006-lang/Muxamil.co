'use client'

import { useRef, useState } from 'react'
import { Camera, Check, Images, Loader2, RefreshCw, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { apiGet, apiUpload } from '@/lib/api-client'

type GalleryImage = {
  path: string
  name: string
  url: string
  source: string
  updatedAt: string | null
}

export function VideoThumbnailPicker({
  value,
  onChange,
}: {
  value: string
  onChange: (url: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [images, setImages] = useState<GalleryImage[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)

  const loadImages = async (refresh = false) => {
    if (loading || uploading || (loaded && !refresh)) return
    setLoading(true)
    setError(null)
    try {
      const result = await apiGet<{ images: GalleryImage[] }>('/api/admin/media-library')
      setImages(result.images ?? [])
      setLoaded(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load saved images.')
    } finally {
      setLoading(false)
    }
  }

  const openGallery = () => {
    setOpen(true)
    if (!loaded) void loadImages()
  }

  const uploadFromDevice = async (file: File | undefined) => {
    if (!file) return

    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])
    if (!allowedTypes.has(file.type.toLowerCase())) {
      setError('Choose a JPEG, PNG or WebP image. Other formats are not accepted by this upload route.')
      return
    }
    if (file.size === 0) {
      setError('The selected image is empty.')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('The image must be 5 MB or smaller.')
      return
    }

    setUploading(true)
    setError(null)
    try {
      // apiUpload handles multipart encoding, same-origin credentials, CSRF,
      // upload transport, and the typed upload descriptor.
      const result = await apiUpload('/api/upload', file, 'wf-media')
      if (!result || typeof result.url !== 'string' || !result.url.trim()) {
        throw new Error('Upload finished but the server did not return an image URL.')
      }

      const uploadedImage: GalleryImage = {
        path: result.url,
        name: file.name,
        url: result.url,
        source: 'Uploaded from this device',
        updatedAt: new Date().toISOString(),
      }
      setImages((current) => [uploadedImage, ...current.filter((image) => image.url !== result.url)])
      setLoaded(true)
      onChange(result.url)
      setOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed. Please try again.')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
      if (cameraInputRef.current) cameraInputRef.current.value = ''
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={openGallery}>
        <Images className="mr-2 h-4 w-4" aria-hidden="true" />
        Choose thumbnail
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Choose a video thumbnail</DialogTitle>
          </DialogHeader>

          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Upload a new image from your phone or computer, take a photo, or choose one already saved in Muxamil.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                tabIndex={-1}
                aria-label="Choose a thumbnail image from this device"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  if (file) void uploadFromDevice(file)
                  event.currentTarget.value = ''
                }}
              />
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                className="sr-only"
                tabIndex={-1}
                aria-label="Take a thumbnail photo with this device"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  if (file) void uploadFromDevice(file)
                  event.currentTarget.value = ''
                }}
              />
              <Button type="button" size="sm" disabled={uploading} onClick={() => fileInputRef.current?.click()}>
                {uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="mr-2 h-4 w-4" aria-hidden="true" />}
                {uploading ? 'Uploadingâ€¦' : 'Upload from device'}
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={uploading} onClick={() => cameraInputRef.current?.click()}>
                <Camera className="mr-2 h-4 w-4" aria-hidden="true" />
                Take photo
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={loading || uploading} onClick={() => void loadImages(true)}>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                Refresh Gallery
              </Button>
            </div>
            {uploading && (
              <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Uploading securely and applying this image as the thumbnailâ€¦
              </div>
            )}
          </div>

          {loading ? (
            <div className="flex min-h-36 items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              Loading saved imagesâ€¦
            </div>
          ) : error ? (
            <p className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive" role="alert">{error}</p>
          ) : images.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <Images className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium">No saved images found</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Use Upload from device above to add a new thumbnail, or choose an image from your saved Muxamil uploads.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {images.map((image) => {
                const selected = value === image.url
                return (
                  <button
                    key={image.path}
                    type="button"
                    onClick={() => {
                      onChange(image.url)
                      setOpen(false)
                    }}
                    aria-pressed={selected}
                    className="group relative min-w-0 overflow-hidden rounded-xl border text-left transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="block aspect-video bg-muted">
                      <img src={image.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </span>
                    <span className="block truncate px-2 py-1.5 text-[11px] font-medium">{image.name}</span>
                    <span className="block px-2 pb-2 text-[10px] text-muted-foreground">{image.source}</span>
                    {selected && (
                      <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                        <Check className="h-4 w-4" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}