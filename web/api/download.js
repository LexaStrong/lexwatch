import { Readable } from 'node:stream';
import dns from 'node:dns/promises';
import net from 'node:net';

const ALLOWED_EXTENSIONS = new Set(['mp4', 'mkv', 'webm', 'mov', 'm4v', 'ts', 'm3u8']);

const CONTENT_TYPE_TO_EXT = {
  'video/mp4': 'mp4',
  'video/x-matroska': 'mkv',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
  'video/mp2t': 'ts',
  'application/vnd.apple.mpegurl': 'm3u8',
  'application/x-mpegurl': 'm3u8',
};

const EXT_TO_CONTENT_TYPE = {
  mp4: 'video/mp4',
  mkv: 'video/x-matroska',
  webm: 'video/webm',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  ts: 'video/mp2t',
  m3u8: 'application/vnd.apple.mpegurl',
};

/**
 * Preserves the exact visible title from the site while removing only characters
 * that operating systems forbid in filenames.
 */
function sanitizeExactTitle(rawTitle) {
  const cleaned = String(rawTitle || 'Lexwatch Video')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Lexwatch Video').slice(0, 180);
}

function inferExtension(urlObj, contentType, requestedExt) {
  const reqClean = String(requestedExt || '').replace(/^\./, '').toLowerCase();
  if (ALLOWED_EXTENSIONS.has(reqClean)) return reqClean;

  const pathname = urlObj.pathname.toLowerCase();
  const match = pathname.match(/\.([a-z0-9]{2,4})$/);
  if (match && ALLOWED_EXTENSIONS.has(match[1])) return match[1];

  const mime = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (CONTENT_TYPE_TO_EXT[mime]) return CONTENT_TYPE_TO_EXT[mime];

  return 'mp4';
}

function isPrivateIp(address) {
  if (net.isIPv4(address)) {
    const parts = address.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(address)) {
    const lower = address.toLowerCase();
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.')
    );
  }
  return true;
}

async function assertPublicHost(hostname) {
  const lower = hostname.toLowerCase();
  if (lower === 'localhost' || lower.endsWith('.localhost') || lower.endsWith('.local')) {
    throw new Error('Blocked private host.');
  }
  if (net.isIP(lower)) {
    if (isPrivateIp(lower)) throw new Error('Blocked private IP.');
    return;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records.length || records.some((r) => isPrivateIp(r.address))) {
    throw new Error('Blocked private network target.');
  }
}

function buildContentDisposition(fileName) {
  const asciiFallback = fileName.replace(/[^\x20-\x7E]/g, '').replace(/"/g, "'").trim() || 'video.mp4';
  const encoded = encodeURIComponent(fileName).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29');
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`;
}

/**
 * Direct video download wrapper.
 * Wraps the target video URL and streams it directly as an attachment whose
 * filename matches the exact title displayed on the site.
 */
export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const rawUrl = String(req.query.url || '').trim();
  const rawTitle = String(req.query.title || '').trim();
  const requestedExt = String(req.query.ext || '').trim();

  if (!rawUrl) {
    return res.status(400).json({ error: 'Missing required "url" query parameter.' });
  }

  let targetUrl;
  try {
    targetUrl = new URL(rawUrl);
  } catch {
    return res.status(400).json({ error: 'Invalid video URL.' });
  }

  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    return res.status(400).json({ error: 'Only http and https URLs are supported.' });
  }

  try {
    await assertPublicHost(targetUrl.hostname);
  } catch (err) {
    return res.status(403).json({ error: err?.message || 'Target host is not allowed.' });
  }

  const upstreamHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    Accept: '*/*',
  };
  const rawReferer = String(req.query.referer || '').trim();
  if (rawReferer && /^https?:\/\//i.test(rawReferer)) {
    upstreamHeaders.Referer = rawReferer;
  }
  if (req.headers.range) {
    upstreamHeaders.Range = req.headers.range;
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: req.method,
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: AbortSignal.timeout(55000),
    });

    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status).json({
        error: `Upstream server returned HTTP ${upstream.status}.`,
      });
    }

    const upstreamContentType = upstream.headers.get('content-type') || '';
    const ext = inferExtension(targetUrl, upstreamContentType, requestedExt);
    const exactTitle = sanitizeExactTitle(rawTitle);
    const fileName = exactTitle.toLowerCase().endsWith(`.${ext}`) ? exactTitle : `${exactTitle}.${ext}`;

    res.status(upstream.status);
    res.setHeader('Content-Type', EXT_TO_CONTENT_TYPE[ext] || upstreamContentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', buildContentDisposition(fileName));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');

    const contentLength = upstream.headers.get('content-length');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    const acceptRanges = upstream.headers.get('accept-ranges');
    if (acceptRanges) res.setHeader('Accept-Ranges', acceptRanges);
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (req.method === 'HEAD' || !upstream.body) {
      return res.end();
    }

    Readable.fromWeb(upstream.body).pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      return res.status(502).json({
        error: 'Failed to wrap video stream for download.',
        detail: err?.message || String(err),
      });
    }
    res.end();
  }
}
