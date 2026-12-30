const TMDB_BASE = 'https://api.themoviedb.org/3';

const ALLOWED_PATH_PREFIXES = [
  '/trending/',
  '/discover/',
  '/search/',
  '/movie/',
  '/tv/',
  '/genre/',
  '/configuration',
];

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const readToken = process.env.TMDB_READ_ACCESS_TOKEN;
  const apiKey = process.env.TMDB_API_KEY;
  const hasReadToken = Boolean(readToken && readToken !== 'your_tmdb_read_token_here');
  const hasApiKey = Boolean(apiKey && apiKey !== 'your_tmdb_api_key_here');

  if (!hasReadToken && !hasApiKey) {
    return res.status(503).json({
      error: 'TMDB credentials are not configured on this deployment. Add TMDB_API_KEY or TMDB_READ_ACCESS_TOKEN in Vercel Project Settings -> Environment Variables.',
    });
  }

  const rawPath = String(req.query.path || '/trending/all/week');
  const path = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;

  if (path.includes('..') || !ALLOWED_PATH_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return res.status(400).json({ error: 'Unsupported TMDB path.' });
  }

  const url = new URL(`${TMDB_BASE}${path}`);
  for (const [key, value] of Object.entries(req.query)) {
    if (key === 'path' || value === undefined) continue;
    if (Array.isArray(value)) {
      url.searchParams.set(key, value[0]);
    } else {
      url.searchParams.set(key, String(value));
    }
  }
  if (!url.searchParams.has('language')) {
    url.searchParams.set('language', 'en-US');
  }

  const headers = { Accept: 'application/json' };
  if (hasReadToken) {
    headers.Authorization = `Bearer ${readToken}`;
  } else {
    url.searchParams.set('api_key', apiKey);
  }

  try {
    const upstream = await fetch(url.toString(), {
      headers,
      signal: AbortSignal.timeout(12000),
    });
    const text = await upstream.text();
    const isSearch = path.startsWith('/search/');
    const cacheHeader = isSearch
      ? 'public, s-maxage=120, stale-while-revalidate=300'
      : 'public, s-maxage=600, stale-while-revalidate=1800';
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', cacheHeader);
    return res.status(upstream.status).send(text);
  } catch (err) {
    return res.status(502).json({ error: 'Failed to reach TMDB.', detail: err?.message || String(err) });
  }
}
