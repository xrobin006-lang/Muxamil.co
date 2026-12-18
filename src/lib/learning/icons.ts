import type { LucideIcon } from 'lucide-react'
import {
  BadgeCheck, Banknote, Bell, Bookmark, Briefcase, CalendarCheck, CirclePlus,
  Clapperboard, Compass, CreditCard, FileSearch, FolderKanban, GraduationCap,
  HandCoins, Headphones, HelpCircle, Lightbulb, ListVideo, Lock, Megaphone,
  MessageSquare, Newspaper, Package, PackageSearch, Play, Receipt, Rocket,
  Search, Settings, Share2, Shield, ShoppingCart, ShoppingBasket, Smartphone,
  Star, Upload, UserRound, Users, Video, Wallet, Zap,
} from 'lucide-react'

/**
 * Muxamil Learning Hub — automatic Feature Icon engine (spec §5.4).
 *
 * Given a tutorial's title + category + feature name + tags, choose the most
 * relevant icon deterministically (never random). The play icon is an
 * interaction indicator on rows, NOT the visual identity of a tutorial.
 *
 * Pure data + pure functions — safe on server and client, no re-renders.
 */

export type IconKey =
  | 'rocket' | 'message-circle' | 'briefcase' | 'compass' | 'shopping-cart'
  | 'shopping-basket' | 'package' | 'package-search' | 'user' | 'newspaper'
  | 'settings' | 'search' | 'lightbulb' | 'users' | 'video' | 'star'
  | 'book-open' | 'smartphone' | 'help-circle' | 'shield' | 'zap'
  | 'wallet' | 'banknote' | 'receipt' | 'credit-card' | 'hand-coins'
  | 'circle-plus' | 'bell' | 'bookmark' | 'folder-kanban' | 'calendar-check'
  | 'play' | 'upload' | 'share' | 'megaphone' | 'graduation-cap'
  | 'clapperboard' | 'headphones' | 'lock' | 'list-video'

export const ICON_KEYS: IconKey[] = [
  'rocket', 'message-circle', 'briefcase', 'compass', 'shopping-cart',
  'shopping-basket', 'package', 'package-search', 'user', 'newspaper',
  'settings', 'search', 'lightbulb', 'users', 'video', 'star', 'book-open',
  'smartphone', 'help-circle', 'shield', 'zap', 'wallet', 'banknote',
  'receipt', 'credit-card', 'hand-coins', 'circle-plus', 'bell', 'bookmark',
  'folder-kanban', 'calendar-check', 'play', 'upload', 'share', 'megaphone',
  'graduation-cap', 'clapperboard', 'headphones', 'lock', 'list-video',
]

/** The admin's curated icon palette (icon-library selection UI). */
export const SELECTABLE_ICON_KEYS: IconKey[] = ICON_KEYS

/** Lucide component per key. Exported for the stable <SmartIcon> wrapper. */
export const ICONS: Record<IconKey, LucideIcon> = {
  'rocket': Rocket,
  'message-circle': MessageSquare,
  'briefcase': Briefcase,
  'compass': Compass,
  'shopping-cart': ShoppingCart,
  'shopping-basket': ShoppingBasket,
  'package': Package,
  'package-search': PackageSearch,
  'user': UserRound,
  'newspaper': Newspaper,
  'settings': Settings,
  'search': Search,
  'lightbulb': Lightbulb,
  'users': Users,
  'video': Video,
  'star': Star,
  'book-open': GraduationCap, // reading/learning docs
  'smartphone': Smartphone,
  'help-circle': HelpCircle,
  'shield': Shield,
  'zap': Zap,
  'wallet': Wallet,
  'banknote': Banknote,
  'receipt': Receipt,
  'credit-card': CreditCard,
  'hand-coins': HandCoins,
  'circle-plus': CirclePlus,
  'bell': Bell,
  'bookmark': Bookmark,
  'folder-kanban': FolderKanban,
  'calendar-check': CalendarCheck,
  'play': Play,
  'upload': Upload,
  'share': Share2,
  'megaphone': Megaphone,
  'graduation-cap': GraduationCap,
  'clapperboard': Clapperboard,
  'headphones': Headphones,
  'lock': Lock,
  'list-video': ListVideo,
}

export function iconComponent(key: string | null | undefined): LucideIcon {
  return (key && key in ICONS ? ICONS[key as IconKey] : null) ?? Play
}

/** Human label for the admin UI. */
export function iconLabel(key: string): string {
  return key.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

// ---------------------------------------------------------------------------
// Keyword → icon mapping. Ordered by domain so the FIRST match wins; more
// specific phrases are listed before generic ones (e.g. "add to cart" before
// "cart"). Each entry: [icon, keywords matched against the haystack].
// ---------------------------------------------------------------------------

type Rule = { icon: IconKey; words: string[] }

const RULES: Rule[] = [
  // Store & products — most specific phrases first (cart/basket before cart; order before product)
  { icon: 'shopping-basket', words: ['add to cart', 'add product to cart', 'basket', 'add item', 'add products'] },
  { icon: 'package', words: ['track order', 'my order', 'track your order', 'orders', 'delivery', 'shipment', 'order status', 'track orders', 'package', 'order'] },
  { icon: 'package-search', words: ['find order', 'search order', 'locate order'] },
  { icon: 'receipt', words: ['receipt', 'invoice', 'bill'] },
  { icon: 'credit-card', words: ['credit card', 'card payment'] },
  { icon: 'shopping-cart', words: ['purchase product', 'buy product', 'order product', 'purchase', 'buy', 'checkout', 'place order', 'shopping cart', 'cart', 'store', 'product'] },
  // Work guideline & payments
  { icon: 'briefcase', words: ['submit work', 'work submission', 'task', 'assignment', 'submit your work', 'work guideline', 'program', 'work'] },
  { icon: 'wallet', words: ['track payment', 'payment progress', 'payout', 'payment', 'wallet', 'earnings', 'balance'] },
  { icon: 'banknote', words: ['payment queue', 'get paid', 'salary', 'cash', 'banknote'] },
  { icon: 'hand-coins', words: ['reward', 'bonus', 'incentive'] },
  { icon: 'calendar-check', words: ['schedule', 'deadline', 'due date', 'calendar'] },
  // Status system
  { icon: 'circle-plus', words: ['create status', 'publish status', 'post status', 'status', 'update status'] },
  // Chat & messaging
  { icon: 'message-circle', words: ['master chat', 'chat', 'message', 'dm', 'message admin', 'conversation'] },
  { icon: 'headphones', words: ['support', 'contact', 'help', 'voice note'] },
  // Communities & people
  { icon: 'users', words: ['join community', 'community', 'members', 'people', 'verify creator', 'creator'] },
  { icon: 'user', words: ['profile', 'account', 'update profile', 'edit profile', 'change password', 'sign in', 'login', 'signup'] },
  { icon: 'shield', words: ['verified', 'verification', 'badge', 'security', 'privacy', 'permission'] },
  // Explore / projects
  { icon: 'folder-kanban', words: ['explore project', 'project', 'projects', 'kanban'] },
  { icon: 'compass', words: ['explore', 'discover', 'browse'] },
  // Posts & feed
  { icon: 'bookmark', words: ['save post', 'saved', 'bookmark', 'save for later', 'favorite', 'save posts'] },
  { icon: 'newspaper', words: ['post', 'feed', 'announcement', 'news', 'update'] },
  { icon: 'megaphone', words: ['announce', 'broadcast', 'official'] },
  // Notifications / saved / search
  { icon: 'bell', words: ['notification', 'notify', 'alert'] },
  { icon: 'search', words: ['search', 'find', 'filter', 'hidden features'] },
  // Learning hub itself / tutorials
  { icon: 'graduation-cap', words: ['tutorial', 'learn', 'learning hub', 'guide', 'education', 'course'] },
  { icon: 'clapperboard', words: ['video guide', 'watch', 'player', 'video'] },
  { icon: 'list-video', words: ['playlist', 'chapter', 'chapters', 'steps', 'list'] },
  { icon: 'play', words: ['play', 'start', 'begin'] },
  // Getting started / tools
  { icon: 'rocket', words: ['getting started', 'onboarding', 'welcome', 'setup', 'install'] },
  { icon: 'smartphone', words: ['install app', 'pwa', 'home screen', 'app', 'mobile'] },
  { icon: 'upload', words: ['upload', 'media', 'photo', 'image', 'attachment'] },
  { icon: 'share', words: ['share', 'social', 'link'] },
  { icon: 'settings', words: ['settings', 'setting', 'preference', 'tool', 'tools', 'website features'] },
  { icon: 'lightbulb', words: ['tip', 'tips', 'trick', 'hidden'] },
  { icon: 'lock', words: ['lock', 'password', 'secure'] },
  { icon: 'zap', words: ['fast', 'speed', 'quick'] },
  { icon: 'star', words: ['featured', 'feature', 'favorite'] },
]

/**
 * Choose the icon for a tutorial. Deterministic:
 *   1. admin-selected iconKey (already validated at save time);
 *   2. keyword match over title + category + feature name + tags —
 *      RULES is ordered so the most specific domain wins;
 *   3. clean default educational icon (graduation cap).
 */
export function smartTutorialIcon(input: {
  title: string
  categoryName?: string | null
  featureName?: string | null
  tags?: string[]
  iconKey?: string | null
}): IconKey {
  if (input.iconKey && ICON_KEYS.includes(input.iconKey as IconKey)) {
    return input.iconKey as IconKey
  }
  const haystack = [
    input.title ?? '',
    input.categoryName ?? '',
    input.featureName ?? '',
    ...(input.tags ?? []),
  ]
    .join(' ')
    .toLowerCase()
  for (const rule of RULES) {
    for (const w of rule.words) {
      if (haystack.includes(w)) return rule.icon
    }
  }
  return 'graduation-cap'
}

/** Category-slug → icon for default categories (used when no keywords match). */
export const CATEGORY_ICON_FALLBACK: Record<string, IconKey> = {
  'getting-started': 'rocket',
  'master-chat': 'message-circle',
  'work-guideline': 'briefcase',
  'projects-explore': 'folder-kanban',
  'muxamil-store': 'shopping-cart',
  'profile-account': 'user',
  'posts-updates': 'newspaper',
  'website-tools': 'settings',
  'hidden-features': 'search',
  'tips-tricks': 'lightbulb',
  communities: 'users',
}
