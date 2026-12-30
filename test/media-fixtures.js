import ytdlp from 'yt-dlp-exec'

export const exampleVideo = {
  title: 'Weekend 🎬',
  url: 'https://video.twimg.com/example.mp4',
  protocol: 'https',
  ext: 'mp4',
  acodec: 'aac',
  thumbnail: 'https://pbs.twimg.com/example.jpg',
}

export function mockExtraction(t, info) {
  return t.mock.method(ytdlp, 'exec', async () => ({ stdout: JSON.stringify(info) }))
}

export function mediaResponse(url) {
  const jpeg = url.pathname.endsWith('.jpg')
  const bytes = jpeg
    ? Buffer.from([255, 216, 255])
    : Buffer.from('000000186674797069736f6d0000020069736f6d69736f32000000086d646174', 'hex')
  return new Response(bytes, {
    headers: { 'Content-Type': jpeg ? 'image/jpeg' : 'video/mp4' },
  })
}
