# AGENTS.md

This Telegram inline bot resolves public links into media and cards. The optional
`/doom` query offers a button for the game in `game/`. See [README.md](README.md)
for supported links, fallback behavior and setup.

## Architecture

- For a new source, extend `parseSource` in `src/urls.ts` and add a handler to
  the `sources` map in `src/inline-query.ts`. Use `load` for remote work and
  `localAnswer` for results that can skip the loading queue.
- Keep provider requests in `src/api/`, extraction in `src/media.ts`, file checks
  in `src/media-probe.ts` and shared Telegram results in `src/results.ts`.
- In `game/`, keep mission rules in `level.ts`, input in `controls.ts` and
  rendering in `display.ts`. Coordinate them in `game.ts`.

## Engineering conventions

- Use npm, Node.js and strict TypeScript with NodeNext ES modules. Write
  relative imports with `.js`. Keep `scripts/` and `test/` in JavaScript ESM.
  Use single quotes and omit semicolons in new code.
- Keep platform rules with their callers. Only Instagram enables `allowSilent`
  when calling the shared `getVideoCandidates` selector.
- Never edit or expose `.env`. Use `logFailure` for external errors and
  `logMediaAnswer` for media decisions. Keep credentials, Telegram IDs,
  usernames, query text, media URLs and raw responses out of logs and test output.

## Behavioral constraints

- Share identical loads in `src/query-scheduler.ts`. Keep debounce and delivery
  deadlines per user. An edit cancels that user's queued answer and leaves
  shared work running for other subscribers.
- Propagate the job's `AbortSignal` and preserve its original `expiresAt`.
  Check cancellation before starting a fallback. Use the shutdown signal
  for shared Spotify token requests so one query cannot cancel them for others.
- Limit Telegram retries to reads via `src/retry.ts`. Never replay
  `answerInlineQuery` or follow redirects on sends.
- Validate source URLs and redirect targets. Restrict yt-dlp to the expected
  extractors and keep cookies, local configuration and plugins disabled.
- Probe the direct MP4 and JPEG cover before offering video. Preserve post
  order and use `createLinkAnswer` for uncached links to the original post.
- Count photos in X `/video/N` positions. Keep anonymous Chrome impersonation
  over IPv4 for Instagram. For TikTok videos, try TikWM before yt-dlp.

## Commands and side effects

- `npm install` downloads and verifies a standalone yt-dlp binary.
- `npm run test:live` contacts real providers and captures answers locally.
  `npm start` starts live Telegram polling. Keep both out of routine tests.

## Verification

- For bot changes, run `npm test`. Exercise the real resolver with fixtures at
  `fetch` and `ytdlp.exec`. Cover relevant success and failure cases, including
  rejected URLs, missing covers, fallback destinations and cache settings.
- Run `npm run build` for bot and game together or `npm run build:game` for
  game-only changes. Treat `dist/` as generated output.
- Report which checks ran. A successful probe or Telegram acknowledgement
  does not establish that Telegram downloaded the media.

## Code Review Rules

- When replacing an export or entry point, check resolver maps, event listeners,
  npm scripts, HTML and tests importing built modules for stale references.
