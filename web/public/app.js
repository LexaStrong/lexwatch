const TMDB_IMAGE = 'https://image.tmdb.org/t/p';
const STORAGE_SAVED_KEY = 'lexwatch_saved_v1';

const state = {
  tab: 'home',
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
};

const els = {
  configBanner: document.getElementById('configBanner'),
  hero: document.getElementById('hero'),
  heroBackdrop: document.getElementById('heroBackdrop'),
  heroBadge: document.getElementById('heroBadge'),
  heroTitle: document.getElementById('heroTitle'),
  heroMeta: document.getElementById('heroMeta'),
  heroOverview: document.getElementById('heroOverview'),
  heroWatchBtn: document.getElementById('heroWatchBtn'),
  heroDetailsBtn: document.getElementById('heroDetailsBtn'),
  heroSaveBtn: document.getElementById('heroSaveBtn'),
  shelves: document.getElementById('shelves'),
  statusMessage: document.getElementById('statusMessage'),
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
  playerModal: document.getElementById('playerModal'),
  playerTitle: document.getElementById('playerTitle'),
  playerSubtitle: document.getElementById('playerSubtitle'),
  playerSourceSelect: document.getElementById('playerSourceSelect'),
  playerDownloadBtn: document.getElementById('playerDownloadBtn'),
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

function itemId(item) {
  return `${item.media_type || (item.first_air_date ? 'tv' : 'movie')}:${item.id}`;
}

function itemTitle(item) {
  return String(item.title || item.name || 'Untitled').trim();
}

function itemYear(item) {
  const date = item.release_date || item.first_air_date || '';
  return date.slice(0, 4);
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
    state.saved.unshift({
      id: item.id,
      media_type: item.media_type || (item.first_air_date ? 'tv' : 'movie'),
      title: item.title || item.name,
      name: item.name || item.title,
      poster_path: item.poster_path,
      backdrop_path: item.backdrop_path,
      release_date: item.release_date,
      first_air_date: item.first_air_date,
      vote_average: item.vote_average,
      overview: item.overview,
    });
    showToast(`Saved "${itemTitle(item)}"`);
  }
  saveJson(STORAGE_SAVED_KEY, state.saved);
  syncSaveButtons();
  if (state.tab === 'saved') renderSaved();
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

/**
 * Strips only OS-forbidden filename characters while preserving the exact title text
 * displayed on the site.
 */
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
    const best =
      streams.find((s) => s.type !== 'm3u8') ||
      streams[0];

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

async function openAutoPlayer(target) {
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

async function tmdbFetch(path, params = {}) {
  const qs = new URLSearchParams({ path, ...params });
  const res = await fetch(`/api/tmdb?${qs.toString()}`);
  if (res.status === 503) {
    els.configBanner.classList.remove('hidden');
    throw new Error('TMDB credentials are not configured.');
  }
  if (!res.ok) {
    throw new Error(`TMDB request failed (${res.status}).`);
  }
  return res.json();
}

function setStatus(text) {
  if (!text) {
    els.statusMessage.classList.add('hidden');
    els.statusMessage.textContent = '';
    return;
  }
  els.statusMessage.textContent = text;
  els.statusMessage.classList.remove('hidden');
}

function createCard(item) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'card';
  const title = itemTitle(item);
  const year = itemYear(item);
  const typeLabel = (item.media_type || (item.first_air_date ? 'tv' : 'movie')) === 'tv' ? 'Series' : 'Movie';
  const rating = item.vote_average ? item.vote_average.toFixed(1) : '';
  const poster = item.poster_path ? `${TMDB_IMAGE}/w342${item.poster_path}` : '/banner.jpg';

  btn.innerHTML = `
    <div class="card-poster-wrap">
      <img class="card-poster" src="${poster}" alt="${escapeHtml(title)}" loading="lazy" />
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

function renderShelf(title, items) {
  if (!items || !items.length) return null;
  const section = document.createElement('section');
  section.className = 'shelf';
  section.innerHTML = `<div class="shelf-header"><h2 class="shelf-title">${escapeHtml(title)}</h2></div>`;
  const row = document.createElement('div');
  row.className = 'shelf-row';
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
    : '/banner.jpg';
  const year = itemYear(item);
  const rating = item.vote_average ? `${item.vote_average.toFixed(1)} / 10` : '';
  const type = (item.media_type || (item.first_air_date ? 'tv' : 'movie')) === 'tv' ? 'Series' : 'Movie';

  els.heroBackdrop.style.backgroundImage = `url("${backdrop}")`;
  els.heroBadge.textContent = `Featured ${type}`;
  els.heroTitle.textContent = title;
  els.heroMeta.textContent = [year, rating].filter(Boolean).join(' · ');
  els.heroOverview.textContent = item.overview || '';
  els.hero.classList.remove('hidden');
  syncSaveButtons();
}

function setActiveNav(tab) {
  state.tab = tab;
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === tab);
  });
}

async function loadHome() {
  setActiveNav('home');
  els.shelves.innerHTML = '';
  setStatus('Loading catalog...');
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

    setStatus('');
    const heroCandidate = (trending.results || []).find((i) => i.backdrop_path);
    renderHero(heroCandidate || trending.results?.[0]);

    const nodes = [
      renderShelf('Trending Now', trending.results),
      renderShelf('Popular Movies', (movies.results || []).map((m) => ({ ...m, media_type: 'movie' }))),
      renderShelf('Popular Series', (series.results || []).map((s) => ({ ...s, media_type: 'tv' }))),
      renderShelf('Popular Anime', (anime.results || []).map((a) => ({ ...a, media_type: 'tv' }))),
    ].filter(Boolean);

    nodes.forEach((n) => els.shelves.appendChild(n));
  } catch (err) {
    els.hero.classList.add('hidden');
    setStatus(err?.message || 'Could not load catalog.');
  }
}

async function loadCategory(kind) {
  setActiveNav(kind);
  els.hero.classList.add('hidden');
  els.shelves.innerHTML = '';
  setStatus('Loading...');
  try {
    let res;
    let heading = '';
    if (kind === 'movie') {
      res = await tmdbFetch('/discover/movie', { sort_by: 'popularity.desc' });
      heading = 'Popular Movies';
      res.results = (res.results || []).map((i) => ({ ...i, media_type: 'movie' }));
    } else if (kind === 'tv') {
      res = await tmdbFetch('/discover/tv', { sort_by: 'popularity.desc' });
      heading = 'Popular Series';
      res.results = (res.results || []).map((i) => ({ ...i, media_type: 'tv' }));
    } else {
      res = await tmdbFetch('/discover/tv', {
        sort_by: 'popularity.desc',
        with_genres: '16',
        with_original_language: 'ja',
      });
      heading = 'Popular Anime';
      res.results = (res.results || []).map((i) => ({ ...i, media_type: 'tv' }));
    }
    setStatus('');
    const node = renderShelf(heading, res.results);
    if (node) els.shelves.appendChild(node);
  } catch (err) {
    setStatus(err?.message || 'Could not load titles.');
  }
}

function renderSaved() {
  setActiveNav('saved');
  els.hero.classList.add('hidden');
  els.shelves.innerHTML = '';
  if (!state.saved.length) {
    setStatus('No saved titles yet. Open any title and click Save.');
    return;
  }
  setStatus('');
  const node = renderShelf('Saved Titles', state.saved);
  if (node) els.shelves.appendChild(node);
}

async function runSearch(query) {
  const q = query.trim();
  if (!q) return loadHome();
  els.hero.classList.add('hidden');
  els.shelves.innerHTML = '';
  setStatus(`Searching for "${q}"...`);
  try {
    const res = await tmdbFetch('/search/multi', { query: q, page: '1' });
    const filtered = (res.results || []).filter(
      (i) => i.media_type === 'movie' || i.media_type === 'tv'
    );
    if (!filtered.length) {
      setStatus(`No results found for "${q}".`);
      return;
    }
    setStatus('');
    const node = renderShelf(`Results for "${q}"`, filtered);
    if (node) els.shelves.appendChild(node);
  } catch (err) {
    setStatus(err?.message || 'Search failed.');
  }
}

function currentDetailsTarget() {
  const item = state.currentItem;
  if (!item) return null;
  const type = item.media_type || (item.first_air_date ? 'tv' : 'movie');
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
  const type = item.media_type || (item.first_air_date ? 'tv' : 'movie');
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
  els.detailPoster.src = item.poster_path ? `${TMDB_IMAGE}/w342${item.poster_path}` : '/banner.jpg';
  els.detailPoster.alt = exactTitle;
  els.detailHero.style.backgroundImage = item.backdrop_path
    ? `url("${TMDB_IMAGE}/w1280${item.backdrop_path}")`
    : 'url("/banner.jpg")';
  els.episodesSection.classList.add('hidden');
  els.episodesList.innerHTML = '';
  syncSaveButtons();
  setSourceStatus('loading', 'Checking streaming sources...');
  els.detailsModal.classList.remove('hidden');

  // Pre-resolve streams in the background while loading full TMDB details
  const initialTarget = { type, tmdbId: item.id, season: type === 'tv' ? 1 : null, episode: type === 'tv' ? 1 : null, title: exactTitle };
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
    const details = await tmdbFetch(`/${type}/${item.id}`);
    state.currentItem = { ...state.currentItem, ...details, media_type: type };
    if (details.imdb_id) state.currentImdbId = details.imdb_id;
    els.detailTitle.textContent = itemTitle(details);
    state.currentTitle = itemTitle(details);
    els.detailOverview.textContent = details.overview || 'No description available.';
    const runtime = details.runtime ? `${details.runtime} min` : '';
    const seasons = details.number_of_seasons ? `${details.number_of_seasons} season${details.number_of_seasons > 1 ? 's' : ''}` : '';
    els.detailMeta.textContent = [
      itemYear(details),
      runtime || seasons,
      details.vote_average ? `${details.vote_average.toFixed(1)} / 10` : '',
    ].filter(Boolean).join(' · ');

    els.detailGenres.innerHTML = (details.genres || [])
      .map((g) => `<span class="genre-chip">${escapeHtml(g.name)}</span>`)
      .join('');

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
      const still = ep.still_path ? `${TMDB_IMAGE}/w300${ep.still_path}` : '/banner.jpg';
      row.innerHTML = `
        <img class="episode-still" src="${still}" alt="${escapeHtml(exactEpTitle)}" loading="lazy" />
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
        openAutoPlayer(epTarget);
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

// Event bindings
document.querySelectorAll('[data-nav]').forEach((el) => {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    const target = el.dataset.nav;
    if (target === 'home') loadHome();
    else if (target === 'saved') renderSaved();
    else loadCategory(target);
  });
});

document.querySelectorAll('[data-close]').forEach((el) => {
  el.addEventListener('click', () => closeModal(el.dataset.close));
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!els.playerModal.classList.contains('hidden')) closeModal('playerModal');
    else if (!els.detailsModal.classList.contains('hidden')) closeModal('detailsModal');
  }
});

els.searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  runSearch(els.searchInput.value);
});

els.heroWatchBtn.addEventListener('click', () => {
  if (!state.heroItem) return;
  const type = state.heroItem.media_type || (state.heroItem.first_air_date ? 'tv' : 'movie');
  openAutoPlayer({
    type,
    tmdbId: state.heroItem.id,
    season: type === 'tv' ? 1 : null,
    episode: type === 'tv' ? 1 : null,
    title: itemTitle(state.heroItem),
  });
});
els.heroDetailsBtn.addEventListener('click', () => {
  if (state.heroItem) openDetails(state.heroItem);
});
els.heroSaveBtn.addEventListener('click', () => {
  if (state.heroItem) toggleSave(state.heroItem);
});

els.detailPlayBtn.addEventListener('click', () => {
  const target = currentDetailsTarget();
  if (target) openAutoPlayer(target);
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

loadHome();
