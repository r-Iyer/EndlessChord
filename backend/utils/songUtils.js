const { Song } = require('../models/Song');
const { getSongsWithExclusionsFromDb } = require('../helpers/songHelpers');
const logger = require('./loggerUtils');
const { INITIAL_LOAD, INITIAL_SONG_COUNT, DEFAULT_SONG_COUNT, SONG_PATH, RECOMMENDATION_DAYS, RECOMMENDATION_WEIGHTS } = require('../config/constants');

// Parse exclude IDs safely
const parseExcludeIds = (excludeIdsParam) => {
  if (Array.isArray(excludeIdsParam)) {
    return excludeIdsParam.filter(Boolean);
  }
  try {
    return excludeIdsParam ? JSON.parse(excludeIdsParam) : [];
  } catch (error) {
    logger.error('Error parsing excludeIds:', error);
    return [];
  }
};

// Get songs with exclusions and shuffled
const getSongsWithExclusions = async (channel, excludeIds, source, entity) => {
  const genres = channel.genre;
  const languages = channel.language;
  const startYear = channel.startYear;
  const endYear = channel.endYear;
  
  const genreFilter = Array.isArray(genres) ? genres : [genres];
  const languageFilter = Array.isArray(languages) ? languages : [languages];
  
  // Rule I
  // Rule II.1.a, Rule II.2.a, Rule III.1.a, Rule III.2.a
  let songs = await getSongsWithExclusionsFromDb(genreFilter, languageFilter, excludeIds, startYear, endYear);
  
  songs = songs.map(song => (song.toObject ? song.toObject() : { ...song }));
  songs = shuffle(songs);
  
  // Rule II.1.b
  if (entity === SONG_PATH && source === INITIAL_LOAD) {
    songs = songs.slice(0, INITIAL_SONG_COUNT);
  }
  return songs;
};

const rankSongsGlobally = (songs, limit = DEFAULT_SONG_COUNT) => {
  const now = Date.now();
  const ranked = (songs || []).map((song) => {
    const plain = song.toObject ? song.toObject() : { ...song };
    const lastPlayed = plain.lastPlayed ? new Date(plain.lastPlayed).getTime() : 0;
    const elapsedDays = lastPlayed ? Math.max(0, (now - lastPlayed) / 86400000) : 999;

    let recencyWeight = 1;
    if (elapsedDays <= RECOMMENDATION_DAYS.RECENT) recencyWeight = 0.25;
    else if (elapsedDays <= RECOMMENDATION_DAYS.SHORT_TERM) recencyWeight = 0.45;
    else if (elapsedDays <= RECOMMENDATION_DAYS.MEDIUM_TERM) recencyWeight = 0.70;
    else if (elapsedDays < 14) recencyWeight = 0.85;

    const completedCount = Number(plain.completedCount || 0);
    const skippedCount = Number(plain.skippedCount || 0);
    const favoriteCount = Number(plain.favoriteCount || 0);

    const completedBoost = completedCount > 0
      ? RECOMMENDATION_WEIGHTS.COMPLETED * Math.min(completedCount, 5)
      : 0;
    const skippedPenalty = skippedCount > completedCount
      ? RECOMMENDATION_WEIGHTS.SKIPPED * Math.min(skippedCount - completedCount, 5)
      : 0;
    const favoriteBoost = favoriteCount > 0
      ? RECOMMENDATION_WEIGHTS.FAVORITE * Math.min(favoriteCount, 5)
      : 0;

    const score = recencyWeight + completedBoost - skippedPenalty + favoriteBoost;
    return { song: plain, score: Math.max(0.05, score) };
  });

  ranked.sort((a, b) => b.score - a.score);
  const selected = ranked.slice(0, limit).map(({ song }) => song);
  return {
    songs: selected,
    remainingToFill: Math.max(0, limit - selected.length),
  };
};

// Shuffle the songs
const shuffle = (arr) => {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
};

/**
 * Upsert a YouTube-backed song while retaining any known genre and language data.
 */
const upsertYouTubeSong = async (song, baseGenres = [], baseLangs = []) => {
  if (!song?.videoId) {
    throw new Error('Cannot save a song without a YouTube video ID');
  }

  const songGenres = extractSuggestionGenres(song.genre);
  const songLanguages = extractSuggestionLangs(song.language);
  const genre = [...new Set([...baseGenres, ...songGenres])];
  const language = [...new Set([...baseLangs, ...songLanguages])];

  return Song.findOneAndUpdate(
    { videoId: song.videoId },
    {
      $set: {
        title: song.title,
        youtubeMetadata: song.youtubeMetadata,
      },
      $setOnInsert: {
        videoId: song.videoId,
        artist: song.artist,
        composer: song.composer,
        album: song.album || '',
        year: song.year,
        playCount: 0,
        completedCount: 0,
        skippedCount: 0,
        favoriteCount: 0,
      },
      $addToSet: {
        genre: { $each: genre },
        language: { $each: language },
      },
    },
    { upsert: true, returnDocument: 'after' }
  );
};

/**
* From AI’s raw genre(s), return [composite, ...splits].
*/
const extractSuggestionGenres = (rawGenreField) => {
  if (!rawGenreField) return [];
  const rawGenres = Array.isArray(rawGenreField) ? rawGenreField : [rawGenreField];
  
  const splitGenres = rawGenres
  .flatMap((g) =>
    g
  .split(/[\s,&\/-]+/)
  .map((s) => s.trim())
)
.filter(Boolean);

// composite + splits
return [...rawGenres, ...splitGenres];
};

/**
* Normalize AI’s language field into an array.
*/
const extractSuggestionLangs = (rawLangField) => {
  if (!rawLangField) return [];
  return Array.isArray(rawLangField) ? rawLangField : [rawLangField];
};

const normalizeTrackPart = (value) => String(value || '')
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

const getTrackKey = (song) => {
  const title = normalizeTrackPart(song?.title);
  const artist = normalizeTrackPart(song?.artist);
  return title && artist ? `${artist}|${title}` : '';
};

const SEARCH_TITLE_ANNOTATION = /\b(?:full\s+(?:video\s+)?song|video\s+song|official\s+(?:music\s+)?video|music\s+video|official\s+audio|lyrics?\s+video|lyrical\s+video|visualizer)\b/gi;

const normalizeSearchTitle = (value) => String(value || '')
  .replace(SEARCH_TITLE_ANNOTATION, ' ')
  .replace(/\b(?:hd|4k|1080p|2160p|#?shorts)\b/gi, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const getCanonicalSongTitleKey = (songOrTitle) => {
  const song = typeof songOrTitle === 'string'
    ? { title: songOrTitle }
    : songOrTitle || {};
  const metadata = new Set(
    [
      song.artist,
      song.composer,
      song.album,
      song.director,
      song.youtubeMetadata?.channelTitle,
    ]
      .filter(Boolean)
      .flatMap((value) => String(value).split(/[,;&]+/))
      .map((value) => normalizeTrackPart(normalizeSearchTitle(value)))
      .filter(Boolean)
  );
  let title = String(song.title || '').replace(
    /\s*[\[(]([^()[\]]+)[)\]]\s*/g,
    (match, segment) => {
      const normalized = normalizeTrackPart(normalizeSearchTitle(segment));
      return !normalized || metadata.has(normalized) ? ' ' : match;
    }
  );
  const titleParts = title
    .split(/\s+(?:[-–—]\s+)|\s*[|•]\s*|\s+\/\s+/)
    .map((part) => part.trim())
    .filter(Boolean);

  while (titleParts.length > 1 && metadata.has(normalizeTrackPart(normalizeSearchTitle(titleParts[0])))) {
    titleParts.shift();
  }
  while (
    titleParts.length > 1
    && metadata.has(normalizeTrackPart(normalizeSearchTitle(titleParts[titleParts.length - 1])))
  ) {
    titleParts.pop();
  }

  return normalizeTrackPart(normalizeSearchTitle(titleParts.join(' ')));
};

const getSemanticSearchTrackKey = (song) => {
  const title = getCanonicalSongTitleKey(song);
  if (!title) return getTrackKey(song);

  const artist = normalizeTrackPart(song?.artist);
  const channel = normalizeTrackPart(song?.youtubeMetadata?.channelTitle);
  return artist && artist !== channel ? `${title}|${artist}` : title;
};

const isExactSongTitleQuery = (query, song) => {
  const queryTitle = getCanonicalSongTitleKey(query);
  const albumTitle = getCanonicalSongTitleKey(song?.album);
  return Boolean(
    queryTitle
    && queryTitle === getCanonicalSongTitleKey(song)
    && queryTitle !== albumTitle
  );
};

const filterSemanticSearchDuplicates = (songs, excludeIds = [], baseSongs = []) => {
  const validBaseSongs = baseSongs.filter((song) => !isShortVideoSong(song));
  const seenVideoIds = new Set([
    ...excludeIds,
    ...validBaseSongs.map((song) => song?.videoId).filter(Boolean),
  ]);
  const seenTrackKeys = new Set();
  const seenTitles = new Set();
  const seenUncreditedTitles = new Set();

  const remember = (song) => {
    const title = getCanonicalSongTitleKey(song);
    const trackKey = getSemanticSearchTrackKey(song);
    if (title) seenTitles.add(title);
    if (trackKey) seenTrackKeys.add(trackKey);

    const artist = normalizeTrackPart(song?.artist);
    const channel = normalizeTrackPart(song?.youtubeMetadata?.channelTitle);
    if (title && (!artist || artist === channel)) seenUncreditedTitles.add(title);
  };

  validBaseSongs.forEach(remember);
  return (Array.isArray(songs) ? songs : []).filter((song) => {
    if (typeof song?.title !== 'string' || !song.title.trim()) return false;
    if (typeof song?.artist !== 'string' || !song.artist.trim()) return false;
    if (isShortVideoSong(song)) return false;
    if (song.videoId && seenVideoIds.has(song.videoId)) return false;

    const title = getCanonicalSongTitleKey(song);
    const trackKey = getSemanticSearchTrackKey(song);
    const artist = normalizeTrackPart(song.artist);
    const channel = normalizeTrackPart(song.youtubeMetadata?.channelTitle);
    const hasUncreditedArtist = !artist || artist === channel;
    if (
      (trackKey && seenTrackKeys.has(trackKey))
      || (title && hasUncreditedArtist && seenTitles.has(title))
      || (title && !hasUncreditedArtist && seenUncreditedTitles.has(title))
    ) {
      return false;
    }

    if (song.videoId) seenVideoIds.add(song.videoId);
    remember(song);
    return true;
  });
};

const isShortVideoSong = (song) => {
  const metadata = song?.youtubeMetadata || {};
  const durationSeconds = Number(metadata.durationSeconds);
  const searchableText = [
    song?.title,
    metadata.description,
    ...(Array.isArray(metadata.tags) ? metadata.tags : []),
  ].filter(Boolean).join(' ');

  return (Number.isFinite(durationSeconds) && durationSeconds > 0 && durationSeconds <= 60)
    || /#?shorts\b|youtube shorts|shorts video|short version/i.test(searchableText);
};

const filterDuplicateSongs = (songs, excludeIds = [], baseSongs = []) => {
  const seenVideoIds = new Set([
    ...excludeIds,
    ...baseSongs.map((song) => song?.videoId).filter(Boolean),
  ]);
  const seenTracks = new Set(baseSongs.map(getTrackKey).filter(Boolean));

  return (songs || []).filter((song) => {
    if (typeof song?.title !== 'string' || typeof song?.artist !== 'string') return false;
    if (!song.title.trim() || !song.artist.trim()) return false;

    const trackKey = getTrackKey(song);
    if (trackKey && seenTracks.has(trackKey)) return false;
    if (song.videoId && seenVideoIds.has(song.videoId)) return false;

    if (trackKey) seenTracks.add(trackKey);
    if (song.videoId) seenVideoIds.add(song.videoId);
    return true;
  });
};

module.exports = {
  parseExcludeIds,
  getSongsWithExclusions,
  upsertYouTubeSong,
  getTrackKey,
  getCanonicalSongTitleKey,
  getSemanticSearchTrackKey,
  isExactSongTitleQuery,
  filterSemanticSearchDuplicates,
  isShortVideoSong,
  filterDuplicateSongs,
  rankSongsGlobally,
  shuffle
};
