# AGENTS.md

These instructions apply throughout `spotify-telegram-bot`. The bot answers
Telegram inline queries for public links. The optional `/doom` query offers
a button to launch the browser game in `game/`. See [README.md](README.md)
for user-visible behavior.

## Before changing code

1. Trace the affected input from its entry point to the result. Read the
   function that owns the rule, its callers, nearby implementations and tests.
   For a reported bug, start with the exact input, including any URL escapes.
2. Search for the same operation under other names. Reuse an existing function
   when its contract fits. Consider simplifying or adapting it before adding
   another helper. If the rule changes for all callers, rewrite it in one
   place and migrate the callers together.
3. When callers need different policies, keep the decision with each caller
   and share only the common operation. For example, Instagram can allow
   silent video while `getVideoCandidates` owns format selection. Avoid
   copying the selector or adding unrelated platform branches to it.

## Keep one level of abstraction per function

- Make the main path read as a sequence of domain actions. In
  `src/handlers/twitter.ts`, the `/video/N` path gets the requested
  attachment, finds an available video and builds the result. Keep X response
  fields and attachment numbering in `src/api/twitter.ts`, file checks in
  `src/media-probe.ts` and shared Telegram result construction in `src/results.ts`.
- Extract a helper when it names a meaningful operation, hides a rule or
  isolates a library. Inline a pass-through that adds no meaning or contract.
  Put new logic beside the rule it changes before considering `src/utils.ts`.
- For a new platform, extend `parseSource` (`src/urls.ts`) and register the
  handler in `sources` (`src/inline-query.ts`). A handler can provide a
  `localAnswer` or load a complete answer. Use `createLinkAnswer` for
  uncached links. Let `src/query-scheduler.ts` manage shared work and
  deadlines and `src/delivery-queue.ts` limit concurrent sends.
- In `game/`, keep mission rules in `level.ts`, input in `controls.ts` and
  rendering in `display.ts`. Coordinate them in `game.ts`.

## Name values for their role

- Use the vocabulary of the current function. A handler can distinguish
  `postUrl`, `videoCandidates`, `videoUrl` and `thumbnailUrl`. Inside a file
  probe, `headers` and `prefix` are precise. Avoid `data`, `item` or `url2`
  when the reader must inspect the assignment to understand the role.
- Preserve distinctions that affect behavior. A `candidate` becomes an
  `availableVideo` only after `findAvailableVideo` succeeds. Distinguish
  `userId` from `queryId` and a duration (`timeoutMs`) from a deadline
  (`expiresAt`). Name predicates after the decision, e.g. `isAvailablePhoto`.
- Translate provider field names at the boundary. For example,
  `getTikwmPost` turns `hdplay`, `play` and `wmplay` into `candidates`.
  Keep wire names such as `video_url` in the Telegram payload.

## Runtime and libraries

- Use npm, Node.js >=18 and strict TypeScript with NodeNext ES modules.
  Write relative imports with `.js`. Keep `scripts/` and `test/` in JavaScript
  ESM. Use single quotes and omit semicolons in new code. Avoid unrelated
  formatting changes. Reserve comments for non-obvious constraints.
- Check `package.json`, `package-lock.json` and the installed types before
  using a library API. Prefer existing Node.js built-ins and library features
  compatible with the supported Node versions. Reuse `node-telegram-bot-api`
  types for results and options. Validate external data where it enters.
- Keep startup and process signals in `src/index.ts`, polling and shutdown
  in `src/telegram.ts`, retry decisions in `src/retry.ts`, provider API
  requests in `src/api/` and `yt-dlp-exec` arguments and type workarounds
  in `src/media.ts`. The npm `postinstall` script downloads and verifies
  the standalone yt-dlp binary.
- Pass the job's `AbortSignal` to cancellable work. Preserve the original
  `expiresAt` across stages. Use `withTimeout` for shorter limits and check
  cancellation before starting a fallback.
- Never edit or expose `.env`. Use `logFailure` for external errors. Keep
  tokens, signed URLs and raw responses out of logs and test output.

## Verification

- For bot changes, run `npm test`. It compiles the bot and runs local
  `node:test` tests serially. Exercise the real resolver with fixtures at
  the `fetch` and `ytdlp.exec` boundaries. Cover the affected success and
  failure paths, including fallback URLs and cache options when relevant.
- Run `npm run build` for the bot and game together, or `npm run build:game`
  for game-only changes. Treat `dist/` as generated output.
- `npm run test:live` contacts real providers and captures answers locally.
  `npm start` starts Telegram polling. Keep both out of routine local tests.

## Code Review Rules

- Before finishing, read the changed path from the caller's perspective.
  Check for mixed levels of detail, names that hide a value's role and
  new copies of existing rules.
- After replacing code, search for the old names and indirect uses in
  resolver maps, event listeners, npm scripts, HTML and tests importing
  compiled modules. Remove superseded branches, helpers, exports, imports
  and fixtures made unused by the change. Preserve regression coverage.
  Leave unrelated cleanup out of the diff.
