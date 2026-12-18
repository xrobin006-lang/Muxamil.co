# Responsive and interaction QA matrix

The source contains responsive Tailwind breakpoints, mobile navigation, horizontally scrollable data tables/tabs, safe-area padding, and reduced-motion rules. The CSS bundle now uses dynamic viewport units where supported. This is a source-level improvement, not a substitute for browser testing.

## Viewport matrix

| Class | Viewport | Orientation |
|---|---:|---|
| Small Android / iPhone SE width | 320 × 640 | Portrait |
| Compact phone | 360 × 800 | Portrait |
| Standard phone | 390 × 844 | Portrait |
| Large phone | 430 × 932 | Portrait |
| Small tablet | 768 × 1024 | Portrait + landscape |
| Tablet / compact laptop | 1024 × 768 | Landscape |
| Laptop | 1280 × 800 | Landscape |
| Desktop | 1440 × 900 | Landscape |
| Large desktop | 1920 × 1080 | Landscape |

## Screens and interactions to cover

- Public landing/auth/register/login and blocked/maintenance states.
- Member feed, Explore, category, profile, community, saved, people, notifications.
- Homepage Learning Hub hero card: at 320–430 px the description must retain a readable text column and the “Watch Tutorials” CTA must occupy its own full-width row; at 640 px and above the card returns to a single horizontal row without squeezed copy.
- Admin dashboard, analytics, categories, posts, moderation, approvals, users, reports, messages, settings, store/order/payment management.
- Store catalogue, filters, product detail, checkout, download/access, payment status.
- Chat and DMs: message composer, keyboard on mobile, attachment previews, reply/forward/reactions, search, scrolling/pagination, unread jump, presence and typing.
- Work Guideline: landing, auth, programs, guides, submissions, payments, tutorials, Gmail checker/task configuration, admin forms and tables.

## Pass criteria

1. No body-level horizontal overflow at any viewport. Intentional table/tab carousels may scroll within their own container.
2. No clipped dialogs, dropdowns, menus, toasts, sticky headers or bottom navigation; respect iOS safe-area insets and the software keyboard.
3. Interactive controls are keyboard reachable with visible focus; touch targets are comfortably tappable.
4. Forms remain usable at 320px width: labels wrap, inputs shrink, validation messages remain visible, and submit buttons are not obscured.
5. Long text, Urdu/Arabic script, usernames, URLs, code-like strings and large counts wrap/truncate without breaking the page.
6. Images/video preserve aspect ratio; no card/table forces the whole viewport wider.
7. Reduced-motion preference is respected; no essential interaction depends on hover alone.
8. Realtime and async loading states do not cause content jumps or leave permanent skeletons.

Record browser, OS, viewport, tested account role, result, screenshot and console/network errors for every failed case. Test both authenticated member and admin paths.
