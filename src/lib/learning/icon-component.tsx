import type { CSSProperties } from 'react'
import { Play } from 'lucide-react'
import { ICONS, smartTutorialIcon } from './icons'

/**
 * Stable smart-icon component (render-safe).
 *
 * The icon component is resolved by a module-level map lookup — never a
 * function call creating a component during render (react-hooks/
 * static-components). Same shape as the repo's existing `t.icon` tab pattern.
 */
export function SmartIcon({
  icon,
  className,
  style,
  'aria-hidden': ariaHidden,
}: {
  icon: ReturnType<typeof smartTutorialIcon> | string
  className?: string
  style?: CSSProperties
  'aria-hidden'?: 'true' | 'false'
}) {
  const key = icon as string
  const Cmp = ICONS[key as keyof typeof ICONS] ?? Play
  return <Cmp className={className} style={style} aria-hidden={ariaHidden} />
}
