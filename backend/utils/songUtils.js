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
* Upsert (Update / Insert) a single suggestion into the Song collection,
* merging in genres & languages.
*/
const upsertSuggestionSong = async (suggestion, baseGenres, baseLangs) => {
  if (!suggestion?.videoId) {
    throw new Error('Cannot save an AI suggestion without a YouTube video ID');
  }

  const suggestionGenres = extractSuggestionGenres(suggestion.genre);
  const suggestionLangs = extractSuggestionLangs(suggestion.language);
  const genre = [...new Set([...baseGenres, ...suggestionGenres])];
  const language = [...new Set([...baseLangs, ...suggestionLangs])];

  return Song.findOneAndUpdate(
    { videoId: suggestion.videoId },
    {
      $setOnInsert: {
        videoId: suggestion.videoId,
        title: suggestion.title,
        artist: suggestion.artist,
        composer: suggestion.composer,
        album: suggestion.album || 'Unknown',
        year: suggestion.year,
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

module.exports = {
  parseExcludeIds,
  getSongsWithExclusions,
  upsertSuggestionSong,
  rankSongsGlobally,
  shuffle
};
