const TMDB_BASE = 'https://api.themoviedb.org/3';
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Active Stremio-compatible direct-stream add-ons from extensions/index.json
const STREMIO_SOURCES = [
  {
    id: 'hdhub',
    name: 'HdHub',
    baseUrl:
      'https://hdhub.thevolecitor.qzz.io/eyJ0b3Jib3giOiJ1bnNldCIsInF1YWxpdGllcyI6IjIxNjBwLDEwODBwLDcyMHAiLCJzb3J0IjoiZGVzYyJ9',
    priority: 14,
  },
  {
    id: 'yastream',
    name: 'yastream',
    baseUrl: 'https://yastream.tamthai.de',
    priority: 15,
  },
  {
    id: 'fenixflix',
    name: 'FenixFlix',
    baseUrl: 'https://fenixflix.fenixhub.online',
    priority: 18,
  },
];

// Active web-embed fallback players from extensions/index.json
const EMBED_SOURCES = [
  {
    id: 'jett',
    name: 'Jett',
    movieUrl: 'https://vidlink.pro/movie/{tmdbId}',
    tvUrl: 'https://vidlink.pro/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'sova',
    name: 'Sova',
    movieUrl: 'https://vidfast.pro/movie/{tmdbId}?autoPlay=true',
    tvUrl: 'https://vidfast.pro/tv/{tmdbId}/{season}/{episode}?autoPlay=true',
  },
  {
    id: 'iso',
    name: 'Iso',
    movieUrl: 'https://vidnest.fun/movie/{tmdbId}',
    tvUrl: 'https://vidnest.fun/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'phoenix',
    name: 'Phoenix',
    movieUrl: 'https://vidrock.net/movie/{tmdbId}',
    tvUrl: 'https://vidrock.net/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'waylay',
    name: 'Waylay',
    movieUrl: 'https://mapple.tv/watch/movie/{tmdbId}',
    tvUrl: 'https://mapple.tv/watch/tv/{tmdbId}-{season}-{episode}',
  },
  {
    id: 'deadlock',
    name: 'Deadlock',
    movieUrl: 'https://player.vidzee.wtf/embed/movie/{tmdbId}',
    tvUrl: 'https://player.vidzee.wtf/embed/tv/{tmdbId}/{season}/{episode}',
  },
  {
    id: 'astra',
    name: 'Astra',
    movieUrl: 'https://vidsrc.wtf/api/1/movie/?id={tmdbId}',
    tvUrl: 'https://vidsrc.wtf/api/1/tv/?id={tmdbId}&s={season}&e={episode}',
  },
];

function getQualityScore(text) {
  const s = String(text || '').toLowerCase();
  if (/(2160p|4k|uhd)/.test(s)) return 2160;
  if (/(1440p|2k)/.test(s)) return 1440;
  if (/1080p/.test(s)) return 1080;
  if (/720p/.test(s)) return 720;
  if (/480p/.test(s)) return 480;
  if (/360p/.test(s)) return 360;
  return 0;
}

function formatQuality(score) {
  if (score >= 2160) return '4K';
  if (score >= 1440) return '1440p';
  if (score >= 1080) return '1080p';
  if (score >= 720) return '720p';
  if (score >= 480) return '480p';
  if (score >= 360) return '360p';
  return 'Auto';
}

function inferStreamType(url) {
  const lower = String(url || '').toLowerCase();
  if (/\.m3u8(\?|$|#)/.test(lower) || /m3u8/.test(lower)) return 'm3u8';
  if (/\.mkv(\?|$|#)/.test(lower)) return 'mkv';
  if (/\.webm(\?|$|#)/.test(lower)) return 'webm';
  if (/\.mov(\?|$|#)/.test(lower)) return 'mov';
  if (/\.ts(\?|$|#)/.test(lower)) return 'ts';
  return 'mp4';
}

function isDirectVideoUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function fetchImdbId(type, tmdbId) {
  const readToken = process.env.TMDB_READ_ACCESS_TOKEN;
  const apiKey = process.env.TMDB_API_KEY;
  const hasReadToken = Boolean(readToken && readToken !== 'your_tmdb_read_token_here');
  const hasApiKey = Boolean(apiKey && apiKey !== 'your_tmdb_api_key_here');
  if (!hasReadToken && !hasApiKey) return null;

  const url = new URL(`${TMDB_BASE}/${type}/${encodeURIComponent(tmdbId)}/external_ids`);
  const headers = { Accept: 'application/json' };
  if (hasReadToken) {
    headers.Authorization = `Bearer ${readToken}`;
  } else {
    url.searchParams.set('api_key', apiKey);
  }

  try {
    const res = await fetch(url.toString(), {
      headers,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const imdbId = data?.imdb_id;
    return typeof imdbId === 'string' && imdbId.startsWith('tt') ? imdbId : null;
  } catch {
    return null;
  }
}

function buildEmbeds(type, tmdbId, season, episode) {
  return EMBED_SOURCES.map((src) => {
    const template = type === 'movie' ? src.movieUrl : src.tvUrl;
    const url = template
      .replace('{tmdbId}', encodeURIComponent(tmdbId))
      .replace('{season}', encodeURIComponent(season))
      .replace('{episode}', encodeURIComponent(episode));
    return {
      id: src.id,
      source: src.name,
      url,
    };
  });
}

async function queryStremioSource(source, type, candidateIds) {
  const stremioType = type === 'movie' ? 'movie' : 'series';
  const collected = [];

  for (const videoId of candidateIds) {
    const endpoint = `${source.baseUrl.replace(/\/+$/, '')}/stream/${stremioType}/${videoId}.json`;
    try {
      const res = await fetch(endpoint, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(6500),
      });
      if (!res.ok) continue;
      const payload = await res.json();
      const rawStreams = Array.isArray(payload?.streams) ? payload.streams : [];

      for (const s of rawStreams) {
        if (!s || typeof s.url !== 'string' || !isDirectVideoUrl(s.url)) continue;
        // Skip torrent/external-only entries
        if (s.infoHash) continue;

        const metaText = [s.name, s.title, s.description, s.behaviorHints?.filename]
          .filter(Boolean)
          .join(' ');
        const score = getQualityScore(metaText);
        const quality = formatQuality(score);
        const fileType = inferStreamType(s.url);
        const rawHeaders = s.behaviorHints?.proxyHeaders?.request || {};
        const referer = rawHeaders.Referer || rawHeaders.referer || '';

        const labelParts = [source.name, quality];
        if (s.title) {
          const shortTitle = String(s.title).split('\n')[0].trim().slice(0, 42);
          if (shortTitle && shortTitle.toLowerCase() !== quality.toLowerCase()) {
            labelParts.push(shortTitle);
          }
        }

        collected.push({
          id: `${source.id}-${collected.length}`,
          source: source.name,
          name: labelParts.join(' · '),
          quality,
          qualityScore: score,
          url: s.url,
          type: fileType,
          referer,
          priority: source.priority,
        });
      }

      if (collected.length > 0) break;
    } catch {
      // Source timed out or failed; continue to next candidate/source
    }
  }

  return collected;
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const type = req.query.type === 'tv' ? 'tv' : 'movie';
  const tmdbId = String(req.query.tmdbId || '').trim();
  const season = String(req.query.season || '1').trim();
  const episode = String(req.query.episode || '1').trim();
  let imdbId = String(req.query.imdbId || '').trim();

  if (!tmdbId || !/^\d+$/.test(tmdbId)) {
    return res.status(400).json({ error: 'Missing or invalid tmdbId.' });
  }

  if (!imdbId || !imdbId.startsWith('tt')) {
    imdbId = (await fetchImdbId(type, tmdbId)) || '';
  }

  const suffix = type === 'movie' ? '' : `:${season}:${episode}`;
  const candidateIds = [];
  if (imdbId) candidateIds.push(`${imdbId}${suffix}`);
  candidateIds.push(`tmdb:${tmdbId}${suffix}`);

  const results = await Promise.allSettled(
    STREMIO_SOURCES.map((src) => queryStremioSource(src, type, candidateIds))
  );

  const seenUrls = new Set();
  const streams = [];
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const s of r.value) {
      if (seenUrls.has(s.url)) continue;
      seenUrls.add(s.url);
      streams.push(s);
    }
  }

  // Prefer higher quality, direct progressive files (mp4/mkv/webm) over m3u8 for downloads, then source priority.
  streams.sort((a, b) => {
    if (b.qualityScore !== a.qualityScore) return b.qualityScore - a.qualityScore;
    const aProg = a.type !== 'm3u8' ? 1 : 0;
    const bProg = b.type !== 'm3u8' ? 1 : 0;
    if (bProg !== aProg) return bProg - aProg;
    return a.priority - b.priority;
  });

  const embeds = buildEmbeds(type, tmdbId, season, episode);

  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
  return res.status(200).json({
    tmdbId: Number(tmdbId),
    imdbId: imdbId || null,
    type,
    season: type === 'tv' ? Number(season) : null,
    episode: type === 'tv' ? Number(episode) : null,
    streams: streams.slice(0, 20),
    embeds,
  });
}
