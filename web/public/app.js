const TMDB_IMAGE = 'https://image.tmdb.org/t/p';
const STORAGE_SAVED_KEY = 'lexwatch_saved_v1';
const STORAGE_RECENT_KEY = 'lexwatch_recent_v1';
const CACHE_PREFIX = 'lexwatch_tmdb_';
const CACHE_TTL_MS = 5 * 60 * 1000;

const MOVIE_GENRES = [
  { id: '', name: 'All' },
  { id: '28', name: 'Action' },
  { id: '12', name: 'Adventure' },
  { id: '35', name: 'Comedy' },
  { id: '80', name: 'Crime' },
  { id: '18', name: 'Drama' },
  { id: '27', name: 'Horror' },
  { id: '878', name: 'Sci-Fi' },
  { id: '53', name: 'Thriller' },
  { id: '16', name: 'Animation' },
];

const TV_GENRES = [
  { id: '', name: 'All' },
  { id: '10759', name: 'Action & Adventure' },
  { id: '35', name: 'Comedy' },
  { id: '80', name: 'Crime' },
  { id: '18', name: 'Drama' },
  { id: '9648', name: 'Mystery' },
  { id: '10765', name: 'Sci-Fi & Fantasy' },
  { id: '16', name: 'Animation' },
];

const ANIME_GENRES = [
  { id: '', name: 'All' },
  { id: '10759', name: 'Action' },
  { id: '35', name: 'Comedy' },
  { id: '18', name: 'Drama' },
  { id: '9648', name: 'Mystery' },
  { id: '10765', name: 'Fantasy & Sci-Fi' },
];

const memCache = new Map();

const state = {
  tab: 'home',
  selectedGenre: '',
  currentPage: 1,
  totalPages: 1,
  currentQuery: '',
  searchTimer: null,
  searchAbort: null,
  heroItem: null,
  currentItem: null,
  currentTitle: '',
  currentImdbId: null,
  resolvedCache: new Map(),
  activeStreams: [],
  activeEmbeds: [],
  activeStreamIndex: -1,
  activeEmbedIndex: -1,
  activeMode: 'direct',
  playerTarget: null,
  hlsInstance: null,
  hlsScriptPromise: null,
  saved: loadJson(STORAGE_SAVED_KEY, []),
  recent: loadJson(STORAGE_RECENT_KEY, []),
};

const els = {
  configBanner: document.getElementById('configBanner'),
  hero: document.getElementById('hero'),
  heroBackdropImg: document.getElementById('heroBackdropImg'),
  heroBadge: document.getElementById('heroBadge'),
  heroTitle: document.getElementById('heroTitle'),
  heroMeta: document.getElementById('heroMeta'),
  heroOverview: document.getElementById('heroOverview'),
  heroWatchBtn: document.getElementById('heroWatchBtn'),
  heroDetailsBtn: document.getElementById('heroDetailsBtn'),
  heroSaveBtn: document.getElementById('heroSaveBtn'),
  genreBar: document.getElementById('genreBar'),
  shelves: document.getElementById('shelves'),
  statusMessage: document.getElementById('statusMessage'),
  loadMoreWrap: document.getElementById('loadMoreWrap'),
  loadMoreBtn: document.getElementById('loadMoreBtn'),
  searchForm: document.getElementById('searchForm'),
  searchInput: document.getElementById('searchInput'),
  detailsModal: document.getElementById('detailsModal'),
  detailHero: document.getElementById('detailHero'),
  detailPoster: document.getElementById('detailPoster'),
  detailTitle: document.getElementById('detailTitle'),
  detailMeta: document.getElementById('detailMeta'),
  detailGenres: document.getElementById('detailGenres'),
  detailOverview: document.getElementById('detailOverview'),
  sourceDot: document.getElementById('sourceDot'),
  sourceStatusText: document.getElementById('sourceStatusText'),
  detailPlayBtn: document.getElementById('detailPlayBtn'),
  detailDownloadBtn: document.getElementById('detailDownloadBtn'),
  detailSaveBtn: document.getElementById('detailSaveBtn'),
  downloadProgress: document.getElementById('downloadProgress'),
  downloadProgressBar: document.getElementById('downloadProgressBar'),
  downloadProgressText: document.getElementById('downloadProgressText'),
  episodesSection: document.getElementById('episodesSection'),
  seasonSelect: document.getElementById('seasonSelect'),
  episodesList: document.getElementById('episodesList'),
  similarSection: document.getElementById('similarSection'),
  similarList: document.getElementById('similarList'),
  playerModal: document.getElementById('playerModal'),
  playerStage: document.getElementById('playerStage'),
  playerTitle: document.getElementById('playerTitle'),
  playerSubtitle: document.getElementById('playerSubtitle'),
  playerSourceSelect: document.getElementById('playerSourceSelect'),
  playerDownloadBtn: document.getElementById('playerDownloadBtn'),
  playerFullscreenBtn: document.getElementById('playerFullscreenBtn'),
  videoPlayer: document.getElementById('videoPlayer'),
  embedPlayer: document.getElementById('embedPlayer'),
  playerStatus: document.getElementById('playerStatus'),
  toast: document.getElementById('toast'),
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3600);
}

function itemType(item) {
  return item.media_type || (item.first_air_date ? 'tv' : 'movie');
}

function itemId(item) {
  return `${itemType(item)}:${item.id}`;
}

function itemTitle(item) {
  return String(item.title || item.name || 'Untitled').trim();
}

function itemYear(item) {
  const date = item.release_date || item.first_air_date || '';
  return date.slice(0, 4);
}

function compactItem(item) {
  return {
    id: item.id,
    media_type: itemType(item),
    title: item.title || item.name,
    name: item.name || item.title,
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    release_date: item.release_date,
    first_air_date: item.first_air_date,
    vote_average: item.vote_average,
    overview: item.overview,
  };
}

function isSaved(item) {
  const id = itemId(item);
  return state.saved.some((s) => itemId(s) === id);
}

function toggleSave(item) {
  const id = itemId(item);
  if (isSaved(item)) {
    state.saved = state.saved.filter((s) => itemId(s) !== id);
    showToast(`Removed "${itemTitle(item)}" from Saved`);
  } else {
    state.saved.unshift(compactItem(item));
    showToast(`Saved "${itemTitle(item)}"`);
  }
  saveJson(STORAGE_SAVED_KEY, state.saved);
  syncSaveButtons();
  if (state.tab === 'saved') renderSaved();
}

function recordRecent(item) {
  if (!item || !item.id) return;
  const entry = compactItem(item);
  const id = itemId(entry);
  state.recent = [entry, ...state.recent.filter((r) => itemId(r) !== id)].slice(0, 12);
  saveJson(STORAGE_RECENT_KEY, state.recent);
}

function syncSaveButtons() {
  if (state.heroItem) {
    els.heroSaveBtn.textContent = isSaved(state.heroItem) ? 'Saved' : 'Save';
  }
  if (state.currentItem) {
    els.detailSaveBtn.textContent = isSaved(state.currentItem) ? 'Saved' : 'Save';
  }
}

function setSourceStatus(mode, text) {
  els.sourceDot.className = `source-dot ${mode}`;
  els.sourceStatusText.textContent = text;
}

function cacheKeyForTarget(target) {
  return `${target.type}:${target.tmdbId}:${target.season || 0}:${target.episode || 0}`;
}

async function resolveStreams(target) {
  const key = cacheKeyForTarget(target);
  if (state.resolvedCache.has(key)) {
    return state.resolvedCache.get(key);
  }
  const params = new URLSearchParams({
    type: target.type,
    tmdbId: String(target.tmdbId),
  });
  if (target.type === 'tv') {
    params.set('season', String(target.season || 1));
    params.set('episode', String(target.episode || 1));
  }
  if (target.imdbId) {
    params.set('imdbId', target.imdbId);
  }
  const res = await fetch(`/api/streams?${params.toString()}`);
  if (!res.ok) {
    throw new Error(`Could not query streaming sources (${res.status}).`);
  }
  const data = await res.json();
  state.resolvedCache.set(key, data);
  return data;
}

function sanitizeExactFilename(title, ext) {
  const cleanTitle = String(title || 'Lexwatch Video')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/\s+/g, ' ')
    .trim() || 'Lexwatch Video';
  const cleanExt = String(ext || 'mp4').replace(/^\./, '').toLowerCase();
  return cleanTitle.toLowerCase().endsWith(`.${cleanExt}`)
    ? cleanTitle
    : `${cleanTitle}.${cleanExt}`;
}

function inferExtFromUrl(url) {
  try {
    const u = new URL(url);
    const m = u.pathname.toLowerCase().match(/\.([a-z0-9]{2,4})$/);
    if (m) return m[1];
  } catch {
    // ignore
  }
  return 'mp4';
}

function setProgress(percent, label) {
  els.downloadProgress.classList.remove('hidden');
  els.downloadProgressBar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  els.downloadProgressText.textContent = label;
}

function hideProgress() {
  els.downloadProgress.classList.add('hidden');
  els.downloadProgressBar.style.width = '0%';
}

async function downloadHlsWrapped(m3u8Url, exactTitle) {
  setProgress(5, `Fetching playlist for "${exactTitle}"...`);
  const playlistRes = await fetch(m3u8Url);
  if (!playlistRes.ok) {
    throw new Error(`Playlist request failed (HTTP ${playlistRes.status}).`);
  }
  let playlistText = await playlistRes.text();
  let baseUrl = m3u8Url;

  if (playlistText.includes('#EXT-X-STREAM-INF')) {
    const lines = playlistText.split(/\r?\n/);
    let bestBw = -1;
    let bestUrl = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (line.startsWith('#EXT-X-STREAM-INF')) {
        const bwMatch = line.match(/BANDWIDTH=(\d+)/);
        const bw = bwMatch ? Number(bwMatch[1]) : 0;
        const nextLine = (lines[i + 1] || '').trim();
        if (nextLine && !nextLine.startsWith('#') && bw >= bestBw) {
          bestBw = bw;
          bestUrl = new URL(nextLine, baseUrl).toString();
        }
      }
    }
    if (!bestUrl) throw new Error('No playable HLS variant found.');
    const variantRes = await fetch(bestUrl);
    if (!variantRes.ok) throw new Error(`Variant playlist failed (HTTP ${variantRes.status}).`);
    playlistText = await variantRes.text();
    baseUrl = bestUrl;
  }

  const segments = playlistText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => new URL(l, baseUrl).toString());

  if (!segments.length) throw new Error('No video segments found in HLS playlist.');

  const chunks = [];
  for (let i = 0; i < segments.length; i++) {
    const segRes = await fetch(segments[i]);
    if (!segRes.ok) throw new Error(`Segment ${i + 1} failed (HTTP ${segRes.status}).`);
    chunks.push(await segRes.arrayBuffer());
    const pct = Math.round(((i + 1) / segments.length) * 100);
    setProgress(pct, `Wrapping "${exactTitle}" (${i + 1}/${segments.length} segments)...`);
  }

  const fileName = sanitizeExactFilename(exactTitle, 'ts');
  const blob = new Blob(chunks, { type: 'video/mp2t' });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  setProgress(100, `Downloaded "${fileName}".`);
  showToast(`Downloaded "${fileName}"`);
}

async function startAutoDownload(target, triggerBtn) {
  const exactTitle = String(target.title || state.currentTitle || 'Lexwatch Video').trim();
  const originalLabel = triggerBtn ? triggerBtn.textContent : 'Download';
  if (triggerBtn) {
    triggerBtn.disabled = true;
    triggerBtn.textContent = 'Finding file...';
  }
  setProgress(12, `Searching sources for "${exactTitle}"...`);

  try {
    const resolved = await resolveStreams(target);
    const streams = Array.isArray(resolved.streams) ? resolved.streams : [];
    const best = streams.find((s) => s.type !== 'm3u8') || streams[0];

    if (!best) {
      hideProgress();
      showToast(`No downloadable video file found for "${exactTitle}" from active sources yet.`);
      return;
    }

    if (best.type === 'm3u8' || inferExtFromUrl(best.url) === 'm3u8') {
      await downloadHlsWrapped(best.url, exactTitle);
      return;
    }

    const ext = best.type || inferExtFromUrl(best.url);
    const fileName = sanitizeExactFilename(exactTitle, ext);
    const params = new URLSearchParams({
      url: best.url,
      title: exactTitle,
      ext,
    });
    if (best.referer) params.set('referer', best.referer);

    const a = document.createElement('a');
    a.href = `/api/download?${params.toString()}`;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setProgress(100, `Started direct download: "${fileName}"`);
    showToast(`Downloading "${fileName}"`);
  } catch (err) {
    hideProgress();
    showToast(err?.message || `Could not download "${exactTitle}".`);
  } finally {
    if (triggerBtn) {
      triggerBtn.disabled = false;
      triggerBtn.textContent = originalLabel;
    }
  }
}

async function loadHlsLibrary() {
  if (window.Hls) return window.Hls;
  if (!state.hlsScriptPromise) {
    state.hlsScriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';
      s.onload = () => resolve(window.Hls);
      s.onerror = () => reject(new Error('Could not load HLS playback library.'));
      document.head.appendChild(s);
    });
  }
  return state.hlsScriptPromise;
}

function populateSourceSelector() {
  const select = els.playerSourceSelect;
  select.innerHTML = '';

  if (state.activeStreams.length) {
    const group = document.createElement('optgroup');
    group.label = 'Direct Streams';
    state.activeStreams.forEach((s, idx) => {
      const opt = document.createElement('option');
      opt.value = `direct:${idx}`;
      opt.textContent = s.name || `${s.source} · ${s.quality}`;
      group.appendChild(opt);
    });
    select.appendChild(group);
  }

  if (state.activeEmbeds.length) {
    const group = document.createElement('optgroup');
    group.label = 'Streaming Servers';
    state.activeEmbeds.forEach((e, idx) => {
      const opt = document.createElement('option');
      opt.value = `embed:${idx}`;
      opt.textContent = `${e.source} (Player)`;
      group.appendChild(opt);
    });
    select.appendChild(group);
  }

  const totalOptions = state.activeStreams.length + state.activeEmbeds.length;
  select.classList.toggle('hidden', totalOptions === 0);
  if (state.activeMode === 'direct' && state.activeStreamIndex >= 0) {
    select.value = `direct:${state.activeStreamIndex}`;
  } else if (state.activeMode === 'embed' && state.activeEmbedIndex >= 0) {
    select.value = `embed:${state.activeEmbedIndex}`;
  }
}

function destroyActivePlayback() {
  if (state.hlsInstance) {
    state.hlsInstance.destroy();
    state.hlsInstance = null;
  }
  els.videoPlayer.onerror = null;
  els.videoPlayer.pause();
  els.videoPlayer.removeAttribute('src');
  els.videoPlayer.load();
  els.embedPlayer.src = 'about:blank';
}

async function playDirectStream(index) {
  const stream = state.activeStreams[index];
  if (!stream) {
    if (state.activeEmbeds.length > 0) return playEmbed(0);
    els.playerStatus.textContent = 'No playable stream is available for this title yet.';
    els.playerStatus.classList.remove('hidden');
    return;
  }

  destroyActivePlayback();
  state.activeMode = 'direct';
  state.activeStreamIndex = index;
  els.embedPlayer.classList.add('hidden');
  els.videoPlayer.classList.remove('hidden');
  els.playerSubtitle.textContent = `${stream.source} · ${stream.quality} · Direct`;
  els.playerStatus.classList.add('hidden');
  populateSourceSelector();

  const video = els.videoPlayer;
  const fallbackToNext = () => {
    if (index + 1 < state.activeStreams.length) {
      playDirectStream(index + 1);
    } else if (state.activeEmbeds.length > 0) {
      playEmbed(0);
    } else {
      els.playerStatus.textContent = 'Direct stream failed to load.';
      els.playerStatus.classList.remove('hidden');
    }
  };

  video.onerror = fallbackToNext;

  const isHls = stream.type === 'm3u8' || inferExtFromUrl(stream.url) === 'm3u8';
  if (isHls && !video.canPlayType('application/vnd.apple.mpegurl')) {
    try {
      const Hls = await loadHlsLibrary();
      if (Hls && Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true });
        state.hlsInstance = hls;
        hls.on(Hls.Events.ERROR, (_e, data) => {
          if (data?.fatal) fallbackToNext();
        });
        hls.loadSource(stream.url);
        hls.attachMedia(video);
        video.play().catch(() => {});
        return;
      }
    } catch {
      fallbackToNext();
      return;
    }
  }

  video.src = stream.url;
  video.play().catch(() => {});
}

function playEmbed(index) {
  const embed = state.activeEmbeds[index];
  if (!embed) return;
  destroyActivePlayback();
  state.activeMode = 'embed';
  state.activeEmbedIndex = index;
  els.videoPlayer.classList.add('hidden');
  els.embedPlayer.classList.remove('hidden');
  els.playerSubtitle.textContent = `${embed.source} · Stream Player`;
  els.playerStatus.textContent = 'Switch servers from the dropdown if a source is slow or unavailable.';
  els.playerStatus.classList.remove('hidden');
  els.embedPlayer.src = embed.url;
  populateSourceSelector();
}

async function openAutoPlayer(target, sourceItem = null) {
  if (sourceItem) recordRecent(sourceItem);
  else if (state.currentItem) recordRecent(state.currentItem);

  state.playerTarget = target;
  state.currentTitle = target.title;
  els.playerTitle.textContent = target.title;
  els.playerSubtitle.textContent = 'Resolving sources...';
  els.playerStatus.textContent = 'Finding the best available stream...';
  els.playerStatus.classList.remove('hidden');
  els.playerSourceSelect.classList.add('hidden');
  els.videoPlayer.classList.add('hidden');
  els.embedPlayer.classList.add('hidden');
  els.playerModal.classList.remove('hidden');

  try {
    const resolved = await resolveStreams(target);
    state.activeStreams = Array.isArray(resolved.streams) ? resolved.streams : [];
    state.activeEmbeds = Array.isArray(resolved.embeds) ? resolved.embeds : [];

    if (state.activeStreams.length > 0) {
      await playDirectStream(0);
    } else if (state.activeEmbeds.length > 0) {
      playEmbed(0);
    } else {
      els.playerSubtitle.textContent = 'No sources available';
      els.playerStatus.textContent = `No streaming sources responded for "${target.title}".`;
    }
  } catch (err) {
    els.playerSubtitle.textContent = 'Error';
    els.playerStatus.textContent = err?.message || 'Failed to resolve streaming sources.';
  }
}

function getCachedTmdb(cacheKey) {
  const mem = memCache.get(cacheKey);
  if (mem && Date.now() - mem.ts < CACHE_TTL_MS) return mem.data;
  try {
    const raw = sessionStorage.getItem(CACHE_PREFIX + cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Date.now() - parsed.ts < CACHE_TTL_MS) {
      memCache.set(cacheKey, parsed);
      return parsed.data;
    }
    sessionStorage.removeItem(CACHE_PREFIX + cacheKey);
  } catch {
    // ignore storage errors
  }
  return null;
}

function setCachedTmdb(cacheKey, data) {
  const entry = { ts: Date.now(), data };
  memCache.set(cacheKey, entry);
  try {
    sessionStorage.setItem(CACHE_PREFIX + cacheKey, JSON.stringify(entry));
  } catch {
    // ignore storage quota errors
  }
}

async function tmdbFetch(path, params = {}, signal = undefined) {
  const qs = new URLSearchParams({ path, ...params });
  const cacheKey = qs.toString();
  const cached = getCachedTmdb(cacheKey);
  if (cached) return cached;

  const res = await fetch(`/api/tmdb?${cacheKey}`, { signal });
  if (res.status === 503) {
    els.configBanner.classList.remove('hidden');
    throw new Error('TMDB credentials are not configured.');
  }
  if (!res.ok) {
    throw new Error(`TMDB request failed (${res.status}).`);
  }
  const data = await res.json();
  setCachedTmdb(cacheKey, data);
  return data;
}

function setStatus(text, retryFn = null) {
  if (!text) {
    els.statusMessage.classList.add('hidden');
    els.statusMessage.innerHTML = '';
    return;
  }
  els.statusMessage.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = text;
  els.statusMessage.appendChild(span);
  if (retryFn) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-outline btn-sm';
    btn.textContent = 'Retry';
    btn.addEventListener('click', retryFn);
    els.statusMessage.appendChild(btn);
  }
  els.statusMessage.classList.remove('hidden');
}

function renderSkeletons(count = 12) {
  const section = document.createElement('section');
  section.className = 'shelf';
  const row = document.createElement('div');
  row.className = 'shelf-row';
  for (let i = 0; i < count; i++) {
    const card = document.createElement('div');
    card.className = 'skeleton-card';
    card.innerHTML = `
      <div class="skeleton-poster"></div>
      <div class="skeleton-line"></div>
      <div class="skeleton-line short"></div>
    `;
    row.appendChild(card);
  }
  section.appendChild(row);
  els.shelves.innerHTML = '';
  els.shelves.appendChild(section);
}

function createCard(item) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'card';
  const title = itemTitle(item);
  const year = itemYear(item);
  const typeLabel = itemType(item) === 'tv' ? 'Series' : 'Movie';
  const rating = item.vote_average ? item.vote_average.toFixed(1) : '';
  const poster = item.poster_path ? `${TMDB_IMAGE}/w342${item.poster_path}` : '/banner.webp';

  btn.innerHTML = `
    <div class="card-poster-wrap">
      <img class="card-poster" src="${poster}" alt="${escapeHtml(title)}" loading="lazy" decoding="async" />
      ${rating ? `<span class="card-rating">${rating}</span>` : ''}
    </div>
    <div class="card-body">
      <div class="card-title">${escapeHtml(title)}</div>
      <div class="card-sub">${typeLabel}${year ? ` &middot; ${year}` : ''}</div>
    </div>
  `;
  btn.addEventListener('click', () => openDetails(item));
  return btn;
}

function renderShelf(title, items, options = {}) {
  if (!items || !items.length) return null;
  const section = document.createElement('section');
  section.className = 'shelf';
  const header = document.createElement('div');
  header.className = 'shelf-header';
  const h2 = document.createElement('h2');
  h2.className = 'shelf-title';
  h2.textContent = title;
  header.appendChild(h2);

  if (options.onClear) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'clear-btn';
    clearBtn.textContent = 'Clear';
    clearBtn.addEventListener('click', options.onClear);
    header.appendChild(clearBtn);
  }

  section.appendChild(header);
  const row = document.createElement('div');
  row.className = 'shelf-row';
  if (options.id) row.id = options.id;
  for (const item of items) {
    row.appendChild(createCard(item));
  }
  section.appendChild(row);
  return section;
}

function renderHero(item) {
  if (!item) {
    els.hero.classList.add('hidden');
    return;
  }
  state.heroItem = item;
  const title = itemTitle(item);
  const backdrop = item.backdrop_path
    ? `${TMDB_IMAGE}/w1280${item.backdrop_path}`
    : '/banner.webp';
  const year = itemYear(item);
  const rating = item.vote_average ? `${item.vote_average.toFixed(1)} / 10` : '';
  const type = itemType(item) === 'tv' ? 'Series' : 'Movie';

  els.heroBackdropImg.src = backdrop;
  els.heroBackdropImg.alt = title;
  els.heroBadge.textContent = `Featured ${type}`;
  els.heroTitle.textContent = title;
  els.heroMeta.textContent = [year, rating].filter(Boolean).join(' · ');
  els.heroOverview.textContent = item.overview || '';
  els.hero.classList.remove('hidden');
  syncSaveButtons();
}

function renderGenreBar(kind) {
  const genres =
    kind === 'movie' ? MOVIE_GENRES :
    kind === 'tv' ? TV_GENRES :
    kind === 'anime' ? ANIME_GENRES : null;

  if (!genres) {
    els.genreBar.classList.add('hidden');
    els.genreBar.innerHTML = '';
    return;
  }

  els.genreBar.innerHTML = '';
  for (const g of genres) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `genre-btn${state.selectedGenre === g.id ? ' active' : ''}`;
    btn.textContent = g.name;
    btn.addEventListener('click', () => {
      if (state.selectedGenre === g.id) return;
      state.selectedGenre = g.id;
      loadCategory(kind, 1, false);
    });
    els.genreBar.appendChild(btn);
  }
  els.genreBar.classList.remove('hidden');
}

function setActiveNav(tab, updateHash = true) {
  state.tab = tab;
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === tab);
  });
  if (updateHash && location.hash !== `#${tab}`) {
    history.replaceState(null, '', `#${tab}`);
  }
}

function updateLoadMore() {
  const hasMore = (state.tab === 'movie' || state.tab === 'tv' || state.tab === 'anime' || state.tab === 'search')
    && state.currentPage < state.totalPages;
  els.loadMoreWrap.classList.toggle('hidden', !hasMore);
}

async function loadHome(updateHash = true) {
  setActiveNav('home', updateHash);
  state.selectedGenre = '';
  els.genreBar.classList.add('hidden');
  els.loadMoreWrap.classList.add('hidden');
  setStatus('');
  renderSkeletons(12);
  try {
    const [trending, movies, series, anime] = await Promise.all([
      tmdbFetch('/trending/all/week'),
      tmdbFetch('/discover/movie', { sort_by: 'popularity.desc' }),
      tmdbFetch('/discover/tv', { sort_by: 'popularity.desc' }),
      tmdbFetch('/discover/tv', {
        sort_by: 'popularity.desc',
        with_genres: '16',
        with_original_language: 'ja',
      }),
    ]);

    els.shelves.innerHTML = '';
    const heroCandidate = (trending.results || []).find((i) => i.backdrop_path);
    renderHero(heroCandidate || trending.results?.[0]);

    const nodes = [
      state.recent.length
        ? renderShelf('Continue Watching', state.recent, {
            onClear: () => {
              state.recent = [];
              saveJson(STORAGE_RECENT_KEY, []);
              loadHome(false);
            },
          })
        : null,
      renderShelf('Trending Now', trending.results),
      renderShelf('Popular Movies', (movies.results || []).map((m) => ({ ...m, media_type: 'movie' }))),
      renderShelf('Popular Series', (series.results || []).map((s) => ({ ...s, media_type: 'tv' }))),
      renderShelf('Popular Anime', (anime.results || []).map((a) => ({ ...a, media_type: 'tv' }))),
    ].filter(Boolean);

    nodes.forEach((n) => els.shelves.appendChild(n));
  } catch (err) {
    els.hero.classList.add('hidden');
    els.shelves.innerHTML = '';
    setStatus(err?.message || 'Could not load catalog.', () => loadHome(false));
  }
}

async function loadCategory(kind, page = 1, append = false, updateHash = true) {
  if (!append) {
    setActiveNav(kind, updateHash);
    els.hero.classList.add('hidden');
    setStatus('');
    renderGenreBar(kind);
    renderSkeletons(12);
    state.currentPage = 1;
  } else {
    els.loadMoreBtn.disabled = true;
    els.loadMoreBtn.textContent = 'Loading...';
  }

  try {
    let res;
    let heading = '';
    const params = { sort_by: 'popularity.desc', page: String(page) };
    if (kind === 'movie') {
      if (state.selectedGenre) params.with_genres = state.selectedGenre;
      res = await tmdbFetch('/discover/movie', params);
      heading = state.selectedGenre
        ? `${MOVIE_GENRES.find((g) => g.id === state.selectedGenre)?.name || ''} Movies`
        : 'Popular Movies';
      res.results = (res.results || []).map((i) => ({ ...i, media_type: 'movie' }));
    } else if (kind === 'tv') {
      if (state.selectedGenre) params.with_genres = state.selectedGenre;
      res = await tmdbFetch('/discover/tv', params);
      heading = state.selectedGenre
        ? `${TV_GENRES.find((g) => g.id === state.selectedGenre)?.name || ''} Series`
        : 'Popular Series';
      res.results = (res.results || []).map((i) => ({ ...i, media_type: 'tv' }));
    } else {
      params.with_genres = state.selectedGenre ? `16,${state.selectedGenre}` : '16';
      params.with_original_language = 'ja';
      res = await tmdbFetch('/discover/tv', params);
      heading = state.selectedGenre
        ? `${ANIME_GENRES.find((g) => g.id === state.selectedGenre)?.name || ''} Anime`
        : 'Popular Anime';
      res.results = (res.results || []).map((i) => ({ ...i, media_type: 'tv' }));
    }

    state.currentPage = page;
    state.totalPages = Math.min(res.total_pages || 1, 20);

    if (append) {
      const row = document.getElementById('categoryRow');
      if (row) {
        for (const item of res.results) {
          row.appendChild(createCard(item));
        }
      }
    } else {
      els.shelves.innerHTML = '';
      if (!res.results.length) {
        setStatus('No titles found for this filter.');
      } else {
        const node = renderShelf(heading, res.results, { id: 'categoryRow' });
        if (node) els.shelves.appendChild(node);
      }
    }
    updateLoadMore();
  } catch (err) {
    if (!append) els.shelves.innerHTML = '';
    setStatus(err?.message || 'Could not load titles.', () => loadCategory(kind, page, append, false));
  } finally {
    els.loadMoreBtn.disabled = false;
    els.loadMoreBtn.textContent = 'Load more';
  }
}

function renderSaved(updateHash = true) {
  setActiveNav('saved', updateHash);
  els.hero.classList.add('hidden');
  els.genreBar.classList.add('hidden');
  els.loadMoreWrap.classList.add('hidden');
  els.shelves.innerHTML = '';
  if (!state.saved.length) {
    setStatus('No saved titles yet. Open any title and click Save.');
    return;
  }
  setStatus('');
  const node = renderShelf('Saved Titles', state.saved);
  if (node) els.shelves.appendChild(node);
}

async function runSearch(query, page = 1, append = false) {
  const q = query.trim();
  if (!q) {
    state.currentQuery = '';
    return loadHome();
  }
  if (state.searchAbort) state.searchAbort.abort();
  state.searchAbort = new AbortController();
  state.currentQuery = q;
  state.tab = 'search';
  els.genreBar.classList.add('hidden');
  els.hero.classList.add('hidden');

  if (!append) {
    setStatus('');
    renderSkeletons(10);
  } else {
    els.loadMoreBtn.disabled = true;
    els.loadMoreBtn.textContent = 'Loading...';
  }

  try {
    const res = await tmdbFetch('/search/multi', { query: q, page: String(page) }, state.searchAbort.signal);
    const filtered = (res.results || []).filter(
      (i) => i.media_type === 'movie' || i.media_type === 'tv'
    );
    state.currentPage = page;
    state.totalPages = Math.min(res.total_pages || 1, 20);

    if (append) {
      const row = document.getElementById('searchRow');
      if (row) {
        for (const item of filtered) row.appendChild(createCard(item));
      }
    } else {
      els.shelves.innerHTML = '';
      if (!filtered.length) {
        setStatus(`No results found for "${q}".`);
        els.loadMoreWrap.classList.add('hidden');
        return;
      }
      setStatus('');
      const node = renderShelf(`Results for "${q}"`, filtered, { id: 'searchRow' });
      if (node) els.shelves.appendChild(node);
    }
    updateLoadMore();
  } catch (err) {
    if (err?.name === 'AbortError') return;
    if (!append) els.shelves.innerHTML = '';
    setStatus(err?.message || 'Search failed.', () => runSearch(q, page, append));
  } finally {
    els.loadMoreBtn.disabled = false;
    els.loadMoreBtn.textContent = 'Load more';
  }
}

function currentDetailsTarget() {
  const item = state.currentItem;
  if (!item) return null;
  const type = itemType(item);
  return {
    type,
    tmdbId: item.id,
    imdbId: state.currentImdbId || item.imdb_id || null,
    season: type === 'tv' ? Number(els.seasonSelect.value || 1) : null,
    episode: type === 'tv' ? 1 : null,
    title: state.currentTitle || itemTitle(item),
  };
}

async function openDetails(item) {
  const type = itemType(item);
  state.currentItem = { ...item, media_type: type };
  state.currentImdbId = null;
  const exactTitle = itemTitle(item);
  state.currentTitle = exactTitle;
  hideProgress();

  els.detailTitle.textContent = exactTitle;
  els.detailOverview.textContent = item.overview || 'No description available.';
  els.detailMeta.textContent = [itemYear(item), item.vote_average ? `${item.vote_average.toFixed(1)} / 10` : '']
    .filter(Boolean)
    .join(' · ');
  els.detailGenres.innerHTML = '';
  els.detailPoster.src = item.poster_path ? `${TMDB_IMAGE}/w342${item.poster_path}` : '/banner.webp';
  els.detailPoster.alt = exactTitle;
  els.detailHero.style.backgroundImage = item.backdrop_path
    ? `url("${TMDB_IMAGE}/w1280${item.backdrop_path}")`
    : 'url("/banner.webp")';
  els.episodesSection.classList.add('hidden');
  els.episodesList.innerHTML = '';
  els.similarSection.classList.add('hidden');
  els.similarList.innerHTML = '';
  syncSaveButtons();
  setSourceStatus('loading', 'Checking streaming sources...');
  els.detailsModal.classList.remove('hidden');

  const initialTarget = {
    type,
    tmdbId: item.id,
    season: type === 'tv' ? 1 : null,
    episode: type === 'tv' ? 1 : null,
    title: exactTitle,
  };
  resolveStreams(initialTarget)
    .then((resolved) => {
      if (!state.currentItem || state.currentItem.id !== item.id) return;
      if (resolved.imdbId) state.currentImdbId = resolved.imdbId;
      const directCount = (resolved.streams || []).length;
      const embedCount = (resolved.embeds || []).length;
      if (directCount > 0) {
        setSourceStatus('ready', `${directCount} direct download${directCount > 1 ? 's' : ''} ready · ${embedCount} servers`);
      } else if (embedCount > 0) {
        setSourceStatus('fallback', `${embedCount} streaming servers ready`);
      } else {
        setSourceStatus('', 'No sources available yet');
      }
    })
    .catch(() => {
      if (!state.currentItem || state.currentItem.id !== item.id) return;
      setSourceStatus('', 'Could not reach sources right now');
    });

  try {
    const [details, similar] = await Promise.all([
      tmdbFetch(`/${type}/${item.id}`),
      tmdbFetch(`/${type}/${item.id}/recommendations`).catch(() => ({ results: [] })),
    ]);

    if (!state.currentItem || state.currentItem.id !== item.id) return;

    state.currentItem = { ...state.currentItem, ...details, media_type: type };
    if (details.imdb_id) state.currentImdbId = details.imdb_id;
    els.detailTitle.textContent = itemTitle(details);
    state.currentTitle = itemTitle(details);
    els.detailOverview.textContent = details.overview || 'No description available.';
    const runtime = details.runtime ? `${details.runtime} min` : '';
    const seasons = details.number_of_seasons
      ? `${details.number_of_seasons} season${details.number_of_seasons > 1 ? 's' : ''}`
      : '';
    els.detailMeta.textContent = [
      itemYear(details),
      runtime || seasons,
      details.vote_average ? `${details.vote_average.toFixed(1)} / 10` : '',
    ].filter(Boolean).join(' · ');

    els.detailGenres.innerHTML = (details.genres || [])
      .map((g) => `<span class="genre-chip">${escapeHtml(g.name)}</span>`)
      .join('');

    const recItems = (similar?.results || []).slice(0, 6);
    if (recItems.length) {
      els.similarList.innerHTML = '';
      for (const rec of recItems) {
        els.similarList.appendChild(createCard({ ...rec, media_type: rec.media_type || type }));
      }
      els.similarSection.classList.remove('hidden');
    }

    if (type === 'tv' && Array.isArray(details.seasons) && details.seasons.length) {
      const validSeasons = details.seasons.filter((s) => s.season_number >= 1);
      if (validSeasons.length) {
        els.seasonSelect.innerHTML = validSeasons
          .map((s) => `<option value="${s.season_number}">${escapeHtml(s.name || `Season ${s.season_number}`)}</option>`)
          .join('');
        els.episodesSection.classList.remove('hidden');
        await loadSeason(details.id, validSeasons[0].season_number, itemTitle(details));
      }
    }
  } catch {
    // Keep basic info if details fetch fails
  }
}

async function loadSeason(tvId, seasonNumber, showTitle) {
  els.episodesList.innerHTML = '<div class="status-message">Loading episodes...</div>';
  try {
    const data = await tmdbFetch(`/tv/${tvId}/season/${seasonNumber}`);
    const episodes = data.episodes || [];
    els.episodesList.innerHTML = '';
    for (const ep of episodes) {
      const s = String(seasonNumber).padStart(2, '0');
      const e = String(ep.episode_number).padStart(2, '0');
      const exactEpTitle = `${showTitle} - S${s}E${e}${ep.name ? ` - ${ep.name}` : ''}`;
      const epTarget = {
        type: 'tv',
        tmdbId: tvId,
        imdbId: state.currentImdbId,
        season: seasonNumber,
        episode: ep.episode_number,
        title: exactEpTitle,
      };
      const row = document.createElement('div');
      row.className = 'episode-row';
      const still = ep.still_path ? `${TMDB_IMAGE}/w300${ep.still_path}` : '/banner.webp';
      row.innerHTML = `
        <img class="episode-still" src="${still}" alt="${escapeHtml(exactEpTitle)}" loading="lazy" decoding="async" />
        <div class="episode-meta">
          <div class="episode-name">${escapeHtml(`E${ep.episode_number} · ${ep.name || 'Episode'}`)}</div>
          <div class="episode-overview">${escapeHtml(ep.overview || '')}</div>
        </div>
        <div class="episode-actions">
          <button type="button" class="btn btn-primary btn-sm" data-action="watch">Watch</button>
          <button type="button" class="btn btn-accent btn-sm" data-action="download">Download</button>
        </div>
      `;
      row.querySelector('[data-action="watch"]').addEventListener('click', () => {
        openAutoPlayer(epTarget, state.currentItem);
      });
      const dlBtn = row.querySelector('[data-action="download"]');
      dlBtn.addEventListener('click', () => {
        startAutoDownload(epTarget, dlBtn);
      });
      els.episodesList.appendChild(row);
    }
  } catch (err) {
    els.episodesList.innerHTML = `<div class="status-message">${escapeHtml(err?.message || 'Could not load episodes.')}</div>`;
  }
}

function toggleFullscreen() {
  const target = els.playerStage;
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else if (target.requestFullscreen) {
    target.requestFullscreen().catch(() => {});
  }
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.add('hidden');
  if (id === 'playerModal') {
    destroyActivePlayback();
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function navigateToHash() {
  const hash = (location.hash || '#home').replace(/^#/, '');
  if (hash === 'movie' || hash === 'tv' || hash === 'anime') {
    state.selectedGenre = '';
    loadCategory(hash, 1, false, false);
  } else if (hash === 'saved') {
    renderSaved(false);
  } else {
    loadHome(false);
  }
}

// Event bindings
document.querySelectorAll('[data-nav]').forEach((el) => {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    const target = el.dataset.nav;
    els.searchInput.value = '';
    if (target === 'home') loadHome();
    else if (target === 'saved') renderSaved();
    else {
      state.selectedGenre = '';
      loadCategory(target, 1, false);
    }
  });
});

document.querySelectorAll('[data-close]').forEach((el) => {
  el.addEventListener('click', () => closeModal(el.dataset.close));
});

window.addEventListener('hashchange', navigateToHash);

document.addEventListener('keydown', (e) => {
  const playerOpen = !els.playerModal.classList.contains('hidden');
  const detailsOpen = !els.detailsModal.classList.contains('hidden');
  const inInput = e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT';

  if (e.key === 'Escape') {
    if (playerOpen) closeModal('playerModal');
    else if (detailsOpen) closeModal('detailsModal');
    return;
  }

  if (playerOpen && !inInput) {
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      toggleFullscreen();
    } else if (state.activeMode === 'direct') {
      if (e.key === ' ') {
        e.preventDefault();
        if (els.videoPlayer.paused) els.videoPlayer.play().catch(() => {});
        else els.videoPlayer.pause();
      } else if (e.key === 'ArrowRight') {
        els.videoPlayer.currentTime = Math.min(els.videoPlayer.duration || Infinity, els.videoPlayer.currentTime + 10);
      } else if (e.key === 'ArrowLeft') {
        els.videoPlayer.currentTime = Math.max(0, els.videoPlayer.currentTime - 10);
      }
    }
  }
});

els.searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  clearTimeout(state.searchTimer);
  runSearch(els.searchInput.value);
});

els.searchInput.addEventListener('input', () => {
  clearTimeout(state.searchTimer);
  const val = els.searchInput.value;
  if (!val.trim()) {
    state.currentQuery = '';
    navigateToHash();
    return;
  }
  state.searchTimer = setTimeout(() => runSearch(val), 320);
});

els.loadMoreBtn.addEventListener('click', () => {
  const nextPage = state.currentPage + 1;
  if (state.tab === 'search') {
    runSearch(state.currentQuery, nextPage, true);
  } else if (state.tab === 'movie' || state.tab === 'tv' || state.tab === 'anime') {
    loadCategory(state.tab, nextPage, true, false);
  }
});

els.heroWatchBtn.addEventListener('click', () => {
  if (!state.heroItem) return;
  const type = itemType(state.heroItem);
  openAutoPlayer({
    type,
    tmdbId: state.heroItem.id,
    season: type === 'tv' ? 1 : null,
    episode: type === 'tv' ? 1 : null,
    title: itemTitle(state.heroItem),
  }, state.heroItem);
});
els.heroDetailsBtn.addEventListener('click', () => {
  if (state.heroItem) openDetails(state.heroItem);
});
els.heroSaveBtn.addEventListener('click', () => {
  if (state.heroItem) toggleSave(state.heroItem);
});

els.detailPlayBtn.addEventListener('click', () => {
  const target = currentDetailsTarget();
  if (target) openAutoPlayer(target, state.currentItem);
});
els.detailDownloadBtn.addEventListener('click', () => {
  const target = currentDetailsTarget();
  if (target) startAutoDownload(target, els.detailDownloadBtn);
});
els.detailSaveBtn.addEventListener('click', () => {
  if (state.currentItem) toggleSave(state.currentItem);
});

els.playerDownloadBtn.addEventListener('click', () => {
  if (state.playerTarget) startAutoDownload(state.playerTarget, els.playerDownloadBtn);
});
els.playerFullscreenBtn.addEventListener('click', toggleFullscreen);

els.playerSourceSelect.addEventListener('change', () => {
  const [mode, idxStr] = els.playerSourceSelect.value.split(':');
  const idx = Number(idxStr);
  if (mode === 'direct') playDirectStream(idx);
  else if (mode === 'embed') playEmbed(idx);
});

els.seasonSelect.addEventListener('change', () => {
  if (state.currentItem) {
    loadSeason(state.currentItem.id, Number(els.seasonSelect.value), itemTitle(state.currentItem));
  }
});

navigateToHash();
