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
  filterDuplicateSongs,
  rankSongsGlobally,
  shuffle
};
