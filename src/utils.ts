import type { MessageEntity } from 'node-telegram-bot-api';

const TELEGRAM_CAPTION_LIMIT = 1024;
const LINK_FALLBACK_TEXT = '[link]';
const TRUNCATION_SUFFIX = '...';
const TWITTER_RESERVED_PATHS = new Set([
  'compose',
  'explore',
  'hashtag',
  'home',
  'i',
  'intent',
  'login',
  'messages',
  'notifications',
  'search',
  'settings',
  'share',
  'signup',
]);
const INSTAGRAM_RESERVED_PATHS = new Set([
  'accounts',
  'direct',
  'explore',
  'p',
  'reel',
  'reels',
  'stories',
  'tv',
]);

interface RichCaption {
  caption: string;
  caption_entities?: MessageEntity[];
}

export async function makeRequest(url: string, opts: RequestInit) {
  const response = await fetch(url, opts);
  if (response.ok) {
    return response.json();
  }
  const text = await response.text();

  const { statusText, status } = response;

  let error: any;

  try {
    const json = JSON.parse(text);
    error = new Error();
    error.message = json || `${status} - ${statusText}`;
    error.code = status;
    error.url = response.url;
  } catch (err) {
    error = new Error(`${status} ${statusText} ${text}`);
    error.response = response;
    error.responseText = text;
  }
  error.status = status;
  return error;
}

interface VideoFormat {
  url?: string
  protocol?: string
  container?: string
  format_id?: string
  manifest_url?: string
  vcodec?: string
  acodec?: string
  ext?: string
  height?: number
}

export interface VideoInfo extends VideoFormat {
  formats?: VideoFormat[]
  requested_formats?: VideoFormat[]
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  if (maxLength <= TRUNCATION_SUFFIX.length) {
    return text.slice(0, maxLength);
  }
  return `${text.slice(0, maxLength - TRUNCATION_SUFFIX.length).trimEnd()}${TRUNCATION_SUFFIX}`;
}

function normalizeUsername(username?: string): string | null {
  const trimmed = username?.trim().replace(/^@+/, '');
  if (!trimmed || !/^[a-zA-Z0-9._]{1,64}$/.test(trimmed)) {
    return null;
  }
  return `@${trimmed}`;
}

function normalizeHttpUrl(url?: string): string {
  if (!url) {
    return '';
  }
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch (err) {
    return '';
  }
  return '';
}

function matchesHostname(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function decodePathPart(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch (err) {
    return part;
  }
}

export function normalizeInlineQuery(query: string): string {
  return query.trim().replace(
    /^https?\\?:\/\/(?:[a-z0-9.-]|\\\.)+(?=\/)/i,
    (prefix) => prefix.replace(/\\([:.])/g, '$1'),
  )
}

export function extractFirstHttpUrl(
  ...values: Array<string | undefined>
): string {
  for (const value of values) {
    const match = value?.match(/https?:\/\/[^\s"'<>]+/);
    const url = normalizeHttpUrl(match?.[0] ?? value);
    if (url) {
      return url;
    }
  }
  return '';
}

export function extractUsernameFromUrl(value?: string): string | undefined {
  const url = extractFirstHttpUrl(value);
  if (!url) {
    return undefined;
  }

  const parsed = new URL(url);
  const hostname = parsed.hostname.replace(/^www\./, '').toLowerCase();
  const parts = parsed.pathname
    .split('/')
    .filter(Boolean)
    .map(decodePathPart);
  let username: string | undefined;

  if (matchesHostname(hostname, 'x.com') || matchesHostname(hostname, 'twitter.com')) {
    const [firstPart] = parts;
    if (firstPart && !TWITTER_RESERVED_PATHS.has(firstPart.toLowerCase())) {
      username = firstPart;
    }
  } else if (matchesHostname(hostname, 'tiktok.com')) {
    username = parts.find((part) => part.startsWith('@'))?.slice(1);
  } else if (matchesHostname(hostname, 'instagram.com')) {
    const [firstPart] = parts;
    if (firstPart && !INSTAGRAM_RESERVED_PATHS.has(firstPart.toLowerCase())) {
      username = firstPart;
    }
  }

  return normalizeUsername(username)?.slice(1);
}

export function pickUsername(
  ...values: Array<string | undefined>
): string | undefined {
  for (const value of values) {
    const username = normalizeUsername(value)?.slice(1);
    if (username && !/^\d+$/.test(username)) {
      return username;
    }
  }
  return undefined;
}

export function createPostCaption(
  title: string,
  postUrl: string,
  username?: string,
): RichCaption {
  const linkUrl = normalizeHttpUrl(postUrl);
  const linkText = normalizeUsername(username) ?? LINK_FALLBACK_TEXT;
  const maxTitleLength = linkUrl
    ? TELEGRAM_CAPTION_LIMIT - linkText.length - 1
    : TELEGRAM_CAPTION_LIMIT;
  const captionTitle = truncateText(
    normalizeWhitespace(title) || 'Video',
    maxTitleLength,
  );
  const caption = linkUrl ? `${captionTitle}\n${linkText}` : captionTitle;
  const captionEntities: MessageEntity[] = [
    {
      type: 'bold',
      offset: 0,
      length: captionTitle.length,
    },
  ];

  if (linkUrl) {
    captionEntities.push({
      type: 'text_link',
      offset: captionTitle.length + 1,
      length: linkText.length,
      url: linkUrl,
    });
  }

  return {
    caption,
    caption_entities: captionEntities,
  };
}

function isDirectMp4(format: VideoFormat): format is VideoFormat & { url: string } {
  if (
    !format.url ||
    (format.protocol !== 'http' && format.protocol !== 'https') ||
    format.ext !== 'mp4' ||
    format.vcodec === 'none'
  ) {
    return false
  }
  try {
    const url = new URL(format.url)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      !/\.(?:m3u8?|mpd)$/i.test(url.pathname)
    )
  } catch {
    return false
  }
}

function hasOnlySilentFormats(info: VideoInfo): boolean {
  if (info.requested_formats?.length || (info.acodec && info.acodec !== 'none')) return false
  return (info.formats ?? []).every(format => format.acodec === 'none')
}

export function getBestVideoUrl(info: VideoInfo, { allowSilent = false } = {}): string | null {
  const formats = (info.formats ?? []).filter(isDirectMp4)
  formats.sort((a, b) => (b.height ?? 0) - (a.height ?? 0))
  const candidates = isDirectMp4(info) ? [info, ...formats] : formats
  const video = candidates.find(format => format.acodec !== 'none')
  if (video) return video.url

  if (!allowSilent || !hasOnlySilentFormats(info)) return null
  const standalone = candidates.find(format =>
    !format.manifest_url && format.container !== 'mp4_dash' && !format.format_id?.startsWith('dash-')
  )
  return standalone?.url ?? null
}
