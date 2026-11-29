### Spotify telegram bot
Simple spotify telegram bot which is deployed with heroku
Usage:
- type in telegram @xleepy_bot `spotify share url`

### Instagram

Public Instagram videos use anonymous browser impersonation. The handler does not
load login cookies or yt-dlp configuration files. Instagram can still restrict
anonymous requests. Images and carousels are not supported.

`npm install` installs an official standalone yt-dlp build with `curl-cffi`.

### Zero Signal easter egg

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
