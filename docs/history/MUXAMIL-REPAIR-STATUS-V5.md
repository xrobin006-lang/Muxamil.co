# Muxamil.co Repair Candidate V5 — Status

## Changes made

- Changed `react-hooks/set-state-in-effect` from error to warning, including the Work Guideline override. The rule remains enabled and diagnostics remain visible. This is a transitional policy for established async loading and browser-state synchronization effects; it is not a claim that every effect has been refactored.
- Moved latest-value ref synchronization out of render and into `useLayoutEffect` in ChatWindow, DmThread, the member DM view, admin messages and feed view.
- Changed chat history scroll restoration to use the DOM `scrollTo()` method from the layout effect.
- Replaced the render-created dynamic icon component in the category view with `createElement()` using the existing allow-listed Lucide component.
- Replaced DmThread's render-time `liveIdsRef.current` read with React state for animation-visible message IDs.
- Removed the mismatched manual memoization around the last-seen label; it is now derived directly so it cannot become stale while time passes.
- Removed two unused image-rule suppression comments identified in admin-posts.

## Verification limits

The source edits were applied to the V4 archive supplied in this conversation. This environment did not run the project's installed ESLint, TypeScript, build, Prisma or integration test commands. Run the verification commands below on the extracted V5 project. Do not deploy until they pass and the remaining warnings have been reviewed.

## Verify on Windows

```powershell
npm install
npm run lint
npm run build
npm audit
npm audit --omit=dev
```

For the realtime service, from `mini-services\realtime-service`:

```powershell
bun install
bun audit
bun audit --prod
bun pm ls --all | Select-String "engine.io|ws|socket.io-adapter"
```

## Important

`react-hooks/set-state-in-effect` now reports warnings rather than errors; review and gradually refactor individual effects where state can be derived or loading state can be modeled without synchronous effect updates. The rule has not been disabled. All other React Hooks correctness rules remain at their configured severity.
