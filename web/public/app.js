const TMDB_IMAGE = 'https://image.tmdb.org/t/p';
const STORAGE_SAVED_KEY = 'lexwatch_saved_v1';
const STORAGE_STREAMS_KEY = 'lexwatch_streams_v1';

const state = {
  tab: 'home',
  heroItem: null,
  currentItem: null,
  currentTitle: '',
  currentStreamUrl: '',
  hlsInstance: null,
  saved: loadJson(STORAGE_SAVED_KEY, []),
  streams: loadJson(STORAGE_STREAMS_KEY, {}),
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
  streamUrlInput: document.getElementById('streamUrlInput'),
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
  playerDownloadBtn: document.getElementById('playerDownloadBtn'),
  videoPlayer: document.getElementById('videoPlayer'),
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
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 3200);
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

/**
 * Wraps and downloads an HLS (.m3u8) stream into a single local video file
 * named exactly after the title on the site.
 */
async function downloadHlsWrapped(m3u8Url, exactTitle) {
  setProgress(5, `Fetching playlist for "${exactTitle}"...`);
  const playlistRes = await fetch(m3u8Url);
  if (!playlistRes.ok) {
    throw new Error(`Playlist request failed (HTTP ${playlistRes.status}).`);
  }
  let playlistText = await playlistRes.text();
  let baseUrl = m3u8Url;

  // Resolve master playlist to highest-bandwidth variant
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
    if (!bestUrl) throw new Error('No playable HLS variant found in playlist.');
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
  showToast(`Downloading "${fileName}"`);
}

/**
 * Direct video download entry point.
 * - For progressive video files (MP4/WebM/MKV/MOV/TS): immediately wraps via
 *   /api/download so Content-Disposition uses the exact title shown on the site.
 * - For HLS (.m3u8) streams: wraps all segments into a single video file directly
 *   in the browser named with the exact title shown on the site.
 */
async function triggerDirectDownload(streamUrl, exactTitle) {
  const url = String(streamUrl || '').trim();
  const title = String(exactTitle || state.currentTitle || 'Lexwatch Video').trim();

  if (!url) {
    showToast('Enter a direct video URL first to download.');
    els.streamUrlInput?.focus();
    return;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Only http:// and https:// video links are supported.');
    }
  } catch (err) {
    showToast(err?.message || 'Invalid video URL.');
    return;
  }

  const ext = inferExtFromUrl(url);
  if (ext === 'm3u8') {
    try {
      await downloadHlsWrapped(url, title);
    } catch (err) {
      hideProgress();
      showToast(err?.message || 'Could not wrap HLS stream for download.');
    }
    return;
  }

  const wrappedUrl = `/api/download?url=${encodeURIComponent(url)}&title=${encodeURIComponent(title)}&ext=${encodeURIComponent(ext)}`;
  const fileName = sanitizeExactFilename(title, ext);

  const a = document.createElement('a');
  a.href = wrappedUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast(`Starting direct download: "${fileName}"`);
}

async function tmdbFetch(path, params = {}) {
  const qs = new URLSearchParams({ path, ...params });
  const res = await fetch(`/api/tmdb?${qs.toString()}`);
  if (res.status === 503) {
    els.configBanner.classList.remove('hidden');
    throw new Error('TMDB API key not configured.');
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

async function openDetails(item) {
  const type = item.media_type || (item.first_air_date ? 'tv' : 'movie');
  state.currentItem = { ...item, media_type: type };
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
  els.streamUrlInput.value = state.streams[itemId(state.currentItem)] || '';
  els.episodesSection.classList.add('hidden');
  els.episodesList.innerHTML = '';
  syncSaveButtons();
  els.detailsModal.classList.remove('hidden');

  try {
    const details = await tmdbFetch(`/${type}/${item.id}`);
    state.currentItem = { ...state.currentItem, ...details, media_type: type };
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
        const url = rememberStreamUrl();
        openPlayer(url, exactEpTitle);
      });
      row.querySelector('[data-action="download"]').addEventListener('click', () => {
        const url = rememberStreamUrl();
        triggerDirectDownload(url, exactEpTitle);
      });
      els.episodesList.appendChild(row);
    }
  } catch (err) {
    els.episodesList.innerHTML = `<div class="status-message">${escapeHtml(err?.message || 'Could not load episodes.')}</div>`;
  }
}

function rememberStreamUrl() {
  const url = els.streamUrlInput.value.trim();
  if (state.currentItem && url) {
    state.streams[itemId(state.currentItem)] = url;
    saveJson(STORAGE_STREAMS_KEY, state.streams);
  }
  return url;
}

function openPlayer(streamUrl, exactTitle) {
  const url = String(streamUrl || '').trim();
  const title = exactTitle || state.currentTitle || 'Lexwatch';
  state.currentTitle = title;
  state.currentStreamUrl = url;
  els.playerTitle.textContent = title;
  els.playerStatus.classList.add('hidden');
  els.playerModal.classList.remove('hidden');

  if (!url) {
    els.videoPlayer.removeAttribute('src');
    els.videoPlayer.load();
    els.playerStatus.textContent = 'Paste a direct MP4, WebM, MKV, or M3U8 stream URL in the title dialog to play and download.';
    els.playerStatus.classList.remove('hidden');
    return;
  }

  if (state.hlsInstance) {
    state.hlsInstance.destroy();
    state.hlsInstance = null;
  }

  const video = els.videoPlayer;
  if (inferExtFromUrl(url) === 'm3u8' && !video.canPlayType('application/vnd.apple.mpegurl')) {
    els.playerStatus.textContent = 'Your browser does not play HLS natively. You can still click Download to wrap and save the video directly.';
    els.playerStatus.classList.remove('hidden');
  }

  video.src = url;
  video.play().catch(() => {});
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return;
  modal.classList.add('hidden');
  if (id === 'playerModal') {
    els.videoPlayer.pause();
    els.videoPlayer.removeAttribute('src');
    els.videoPlayer.load();
    if (state.hlsInstance) {
      state.hlsInstance.destroy();
      state.hlsInstance = null;
    }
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
  if (state.heroItem) openDetails(state.heroItem);
});
els.heroDetailsBtn.addEventListener('click', () => {
  if (state.heroItem) openDetails(state.heroItem);
});
els.heroSaveBtn.addEventListener('click', () => {
  if (state.heroItem) toggleSave(state.heroItem);
});

els.detailPlayBtn.addEventListener('click', () => {
  const url = rememberStreamUrl();
  openPlayer(url, state.currentTitle);
});
els.detailDownloadBtn.addEventListener('click', () => {
  const url = rememberStreamUrl();
  triggerDirectDownload(url, state.currentTitle);
});
els.detailSaveBtn.addEventListener('click', () => {
  if (state.currentItem) toggleSave(state.currentItem);
});

els.playerDownloadBtn.addEventListener('click', () => {
  triggerDirectDownload(state.currentStreamUrl, state.currentTitle);
});

els.seasonSelect.addEventListener('change', () => {
  if (state.currentItem) {
    loadSeason(state.currentItem.id, Number(els.seasonSelect.value), itemTitle(state.currentItem));
  }
});

loadHome();
