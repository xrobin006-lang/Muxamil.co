'use client'

import { useEffect, useSyncExternalStore } from 'react'
import {
  getActiveVideoPlayerId,
  releaseVideoPlayback,
  claimVideoPlayback,
  subscribeToActiveVideoPlayer,
} from '@/lib/video-playback'

let nativeVideoSequence = 0

/**
 * Bridges native HTMLVideoElement playback into the shared player registry.
 * Embedded players subscribe to the same registry and unmount/pause when a
 * different player claims playback.
 */
export function VideoPlaybackCoordinator() {
  const activePlayerId = useSyncExternalStore(
    subscribeToActiveVideoPlayer,
    getActiveVideoPlayerId,
    () => null,
  )

  useEffect(() => {
    const onPlay = (event: Event) => {
      const video = event.target
      if (!(video instanceof HTMLVideoElement)) return

      if (!video.dataset.muxPlaybackId) {
        nativeVideoSequence += 1
        video.dataset.muxPlaybackId = `native-video-${nativeVideoSequence}`
      }
      claimVideoPlayback(video.dataset.muxPlaybackId)
    }

    const onPause = (event: Event) => {
      const video = event.target
      if (!(video instanceof HTMLVideoElement)) return
      const playerId = video.dataset.muxPlaybackId
      if (playerId) releaseVideoPlayback(playerId)
    }

    document.addEventListener('play', onPlay, true)
    document.addEventListener('pause', onPause, true)
    return () => {
      document.removeEventListener('play', onPlay, true)
      document.removeEventListener('pause', onPause, true)
    }
  }, [])

  useEffect(() => {
    if (!activePlayerId) return

    document.querySelectorAll<HTMLVideoElement>('video').forEach((video) => {
      if (video.dataset.muxPlaybackId !== activePlayerId) video.pause()
    })
  }, [activePlayerId])

  return null
}