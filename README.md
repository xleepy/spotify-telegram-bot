# Spotify Telegram bot

Enter `@xleepy_bot` followed by one public URL in a Telegram chat. The bot
looks up the post and offers inline results. When a supported post is
unavailable it offers a link back to the original with caching disabled.

| Source | Inline result |
| --- | --- |
| Spotify | Track, album or playlist card. Playlists try oEmbed first and can fall back to the Web API. |
| X / Twitter | A choice of available videos in post order. A URL ending in `/video/N` requests that attachment only. |
| Instagram | Reels, available videos from a carousel, or a verified display JPEG for an image post when supplied by the extractor. |
| TikTok | A direct video from TikWM or yt-dlp. Photo galleries keep the post link. |

## Loading media

The bot requests the beginning of each candidate MP4 and its JPEG cover
from known media hosts. It skips inaccessible files and videos with a
known size above 20 MiB. A successful check from the bot host cannot
guarantee delivery from Telegram's network.

The bot waits 500 ms after the last edit. Identical pending loads share
one job, and the last subscriber leaving cancels it. Up to two jobs run
at once. Each job has eight seconds including queue time after the
initial delay. Local answers such as `/doom` and TikTok photo links skip
the loading queue. The bot returns up to 50 videos in post order and
keeps verified videos when the time for checking the remaining files runs out.

Delivery has a separate queue with up to four concurrent sends. Each user
has nine seconds after debounce for a send to start, including one second
for a timeout link after the eight-second loading budget. Joining an existing
load keeps the new user's own delivery deadline. Editing the query cancels
any answer still waiting to be sent.

Explicit X video links use the public X embed endpoint. The bot checks
the requested position against the original post's attachments, counting
photos in the numbering. If the attachment cannot be verified, the bot
offers the original link. Whole posts use yt-dlp.

Public Instagram posts use anonymous Chrome impersonation over IPv4.
The extractor ignores login cookies and local yt-dlp configuration.
Instagram may still restrict access. `npm install` installs the
standalone yt-dlp build with `curl-cffi`.

## Running the bot

Set `API_TOKEN`, run `npm run build`, then start one instance with
`npm start`. The bot explicitly requests `inline_query` updates on every
poll, replacing any previous update filter. If switching from a
webhook, call [deleteWebhook](https://core.telegram.org/bots/api#deletewebhook)
with `drop_pending_updates` set to `false` before starting the bot to keep
queued updates. The bot never removes a webhook automatically.

The bot retries temporary failures (including HTTP 408) and malformed
responses during startup and polling. The delay doubles from 1 to 30
seconds and respects longer `retry_after` values. Each successful read
resets the delay, even when Telegram returns an empty list. The bot uses
the HTTP error status even if the body is truncated or reports another code.

The bot checks all update IDs before scheduling a batch. Invalid or
unordered IDs prevent the offset from advancing. A malformed inline query
with a valid update ID is logged and skipped so the rest of the batch can run.
After scheduling, the bot requests the next ID to acknowledge the batch.
It drops the offset after an empty poll or after 24 hours without a
successful poll, so it can accept lower IDs after a long idle period.
Pending queries live in memory and can be lost on restart.

An invalid token or a persistent polling conflict (HTTP 409) causes the
bot to exit with code 1. For a conflict, the bot retries up to 10 times
at five-second intervals. Check for a second instance or an active webhook.

Each send gets one attempt. The Telegram client rejects redirects to
prevent a second POST. A rate limit (HTTP 429), timeout, lost response
or missing confirmation is logged without resending the answer.

On SIGINT, SIGTERM or a fatal polling error the bot cancels polling,
retry waits, pending work, active requests and running yt-dlp processes.
Shutdown also cancels a shared Spotify token request. Cancelling one query
leaves that request available to other queries. The bot waits up to five
seconds for active jobs and sends to settle.

## Diagnosing a link instead of a video

The bot writes one JSON line to stderr with `event: "media_answer"` after
each attempted Instagram, X or TikTok inline answer. Search by UTC time and
`postId` (the public post ID or shortcode, including the requested X slot).
Short links and Instagram share links omit the ID. The record excludes
usernames, Telegram identifiers, query text, media URLs and raw provider data.

- `result: "link"` means the bot offered the original link. Check `issues`
  for the stage and reason. A `thumbnail` HTTP 403 means the cover was
  inaccessible. A `video` failure with `tooLarge` includes the size in bytes.
  `selection/noCandidates` means no eligible MP4 was found. `scheduler/timeout`
  means the loading deadline expired, including time spent waiting in the queue.
- `result: "video"` or `"photo"` means the bot offered media. A recovered
  candidate or partially playable carousel counts as a successful selection.
- `confirmed: true` means Telegram acknowledged the inline answer. Whether a
  user selected it or Telegram downloaded the file remains unknown. With
  `confirmed: false`, check the separate Telegram delivery error.

Long failure lists retain the first nine issues and the final one. The
`omitted` field counts skipped entries. Requests cancelled before delivery
and cached answers served entirely by Telegram produce no new record.

## Verification

After installing dependencies, run the tests on Node.js 18.20.8 or 22.
Both test commands compile the bot before loading it. To build the bot
and game together, use `npm run build`.

```sh
npm test
```

The default tests use local fixtures. To exercise public examples with
the installed yt-dlp and real provider requests, set the Spotify
`CLIENT_ID` and `CLIENT_SECRET` environment variables or provide a local
`.env` and run `npm run test:live`. The live suite uses a local receiver
for inline answers. It does not need `API_TOKEN`, start polling, or send
messages. Availability, rate limits and regional restrictions can change
the results. The suite rejects timeouts and rate limits, checks the
destination of fallback links and verifies the selected X video's ID.
If an unexpected source error produces an expected link, the suite
checks the link but reports the case as skipped. The output shows each
result type without signed media URLs.

## Zero Signal easter egg

Type `@xleepy_bot /doom` in a chat and tap **Play Zero Signal** to open the
single-level first-person game. Use WASD to move, the mouse or arrow keys to
aim, and click or press Space to fire. Click the view to capture the cursor
where supported and press Esc to release it. On phones, move with the joystick,
swipe to aim, and use the Fire button. The game enters fullscreen on supported
clients when you start the level. Every new run starts in the same lobby and
generates a layout beyond it. A retry uses the same layout.

The game sources are in `game/`. Run `npm run build` to build the bot and the
game, or use `npm run build:game` to build only the game. To enable the command,
publish the contents of `dist/game/` on an HTTPS static host and set
`DOOM_GAME_URL` in the bot's environment to the page URL, for example
`https://example.com/zero-signal/`. Start the built bot with `npm start`.
