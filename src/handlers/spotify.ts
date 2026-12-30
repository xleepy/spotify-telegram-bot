import { randomUUID } from 'node:crypto'
import type { InlineQueryResultArticle } from 'node-telegram-bot-api'
import { createSpotifyClient } from '../api/spotify.js'

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function createSpotifyResolver(shutdown?: AbortSignal) {
  const getSpotifyMetadata = createSpotifyClient(shutdown)

  return async function resolveSpotify(url: URL, signal?: AbortSignal) {
    const { name, artists, image } = await getSpotifyMetadata(url, signal)
    const title = artists.length ? `${artists.join(', ')}: ${name}` : name
    const lines = [
      `<b>${escapeHtml(title)}</b>`,
      `<a href="${url.href}">Spotify</a>`,
    ]
    if (!url.pathname.startsWith('/playlist/')) {
      const search = `https://www.youtube.com/results?search_query=${encodeURIComponent(title)}`
      lines.push(`<a href="${search}">Youtube</a>`)
    }

    const article: InlineQueryResultArticle = {
      id: randomUUID(),
      type: 'article',
      title,
      description: title,
      thumbnail_url: image?.url,
      thumbnail_width: image?.width,
      thumbnail_height: image?.height,
      input_message_content: {
        message_text: lines.join('\n'),
        parse_mode: 'HTML',
        link_preview_options: { url: url.href, prefer_large_media: true },
      },
    }
    return { results: [article] }
  }
}
