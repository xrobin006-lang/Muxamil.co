import { useSyncExternalStore } from 'react'

type Listener = () => void

let activePlayerId: string | null = null
const listeners = new Set<Listener>()

function emitChange() {
  for (const listener of listeners) listener()
}

export function getActiveVideoPlayerId(): string | null {
  return activePlayerId
}

export function subscribeToActiveVideoPlayer(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function claimVideoPlayback(playerId: string): void {
  if (!playerId || activePlayerId === playerId) return
  activePlayerId = playerId
  emitChange()
}

export function releaseVideoPlayback(playerId: string): void {
  if (!playerId || activePlayerId !== playerId) return
  activePlayerId = null
  emitChange()
}

export function useVideoPlaybackActive(playerId: string): boolean {
  const active = useSyncExternalStore(
    subscribeToActiveVideoPlayer,
    getActiveVideoPlayerId,
    () => null,
  )
  return active === playerId
}