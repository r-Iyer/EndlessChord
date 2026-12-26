const {
  MINIMUM_SONG_COUNT,
  DEFAULT_SONG_COUNT,
  SONG_PATH,
  INITIAL_LOAD,
  INITIAL_SONG_COUNT,
  RECOMMENDATION_PROMPT_TEMPLATE,
  SEARCH_PROMPT_TEMPLATE,
} = require('../config/constants');
const {
  upsertYouTubeSong,
  filterDuplicateSongs,
  rankSongsGlobally,
  shuffle,
} = require('./songUtils');
const { normalizeBaseFields } = require('./channelUtils.js');
const youtubeUtils = require('./youtubeUtils');
const aiHelpers = require('../helpers/aiHelpers');
const logger = require('./loggerUtils');

const AI_CANDIDATE_BUFFER = 2;


const addAISuggestionsIfNeeded = async (
  songs,
  channel,
  excludeIds,
  source = null,
  entity = null,
) => {
  const maximumSongCount = source === INITIAL_LOAD ? INITIAL_SONG_COUNT : DEFAULT_SONG_COUNT;
  songs = (songs || []).slice(0, maximumSongCount);

  if (entity === SONG_PATH) {
    const ranked = rankSongsGlobally(songs, maximumSongCount);
    songs = ranked.songs;
  }

  // If the request is not for songs (/songs) for a particular channel (e.g. /search) OR it's an initial load,
  // and we already have enough songs, skip AI suggestions and return early.
  if ((entity !== SONG_PATH || source === INITIAL_LOAD) && songs.length >= MINIMUM_SONG_COUNT) {
    songs = songs.slice(0, INITIAL_SONG_COUNT);
    return { songs, aiSuggestionsAdded: false };
  }

  const songsNeeded = Math.max(0, maximumSongCount - songs.length);
  if (songsNeeded === 0) {
    return { songs: shuffle(songs), aiSuggestionsAdded: false };
  }

  const aiSuggestions = await getUniqueAISuggestions(
    channel,
    excludeIds,
    songs,
    songsNeeded
  );
  const { baseGenres, baseLangs } = normalizeBaseFields(channel);
  const newSongs = await Promise.all(
    aiSuggestions.map((suggestion) =>
      upsertYouTubeSong(suggestion, baseGenres, baseLangs)
    )
  );

  const updatedSongs = [...shuffle(songs), ...shuffle(newSongs)].map(
    (song) => song.toObject?.() || { ...song }
  );

  return {
    songs: updatedSongs,
    aiSuggestionsAdded: newSongs.length > 0,
  };
};


/**
* Get one AI candidate batch, resolve videos, then filter duplicates.
*/
async function getUniqueAISuggestions(channel, excludeIds, baseSongs, maximumSongCount) {
  if (maximumSongCount <= 0) return [];

  const candidateCount = maximumSongCount + AI_CANDIDATE_BUFFER;
  const suggestions = await getAISuggestions(channel, candidateCount, excludeIds, baseSongs);
  return suggestions.slice(0, maximumSongCount);
}

/**
* Filters duplicate IDs and normalized artist/title pairs.
*/
function filterAISuggestions(aiSuggestions, excludeIds, baseSongs) {
  return filterDuplicateSongs(aiSuggestions, excludeIds, baseSongs);
}

//Get AI suggestions and fetch YouTube video details
async function getAISuggestions(channel, song_count, excludeIds = [], baseSongs = []) {
  const recommendedSongs = await getAIRecommendations(channel, song_count, baseSongs);
  const uniqueCandidates = filterAISuggestions(recommendedSongs, [], baseSongs);
  const youtubeSongs = await youtubeUtils.getYouTubeVideoDetails(uniqueCandidates);
  const uniqueYoutubeSongs = filterAISuggestions(youtubeSongs, excludeIds, baseSongs);
  logger.info(`[getAISuggestions] Resolved YouTube videos: ${uniqueYoutubeSongs.length}`);
  return uniqueYoutubeSongs;
}

async function getAISearchPlan(searchQuery, requestedCount, baseSongs = []) {
  if (requestedCount <= 0) {
    return { intent: 'other', databaseSearchTerms: [], genres: [], songs: [] };
  }

  const candidateCount = requestedCount + AI_CANDIDATE_BUFFER;
  const recommendationPrompt = buildAISearchPrompt(
    searchQuery,
    candidateCount,
    baseSongs
  );
  const plan = await aiHelpers.getAISearchPlanGemini(
    recommendationPrompt,
    `search: ${searchQuery}`
  );
  return {
    intent: plan.intent || 'other',
    databaseSearchTerms: plan.databaseSearchTerms.slice(0, 5),
    genres: Array.isArray(plan.genres) ? plan.genres.slice(0, 3) : [],
    songs: plan.songs,
  };
}

async function resolveAISearchSuggestions(
  candidates,
  requestedCount,
  excludeIds = [],
  baseSongs = []
) {
  if (requestedCount <= 0) return [];

  const candidateCount = requestedCount + AI_CANDIDATE_BUFFER;
  const uniqueCandidates = filterDuplicateSongs(candidates, [], baseSongs)
    .slice(0, candidateCount);
  const youtubeSongs = await youtubeUtils.getYouTubeVideoDetails(uniqueCandidates);
  const uniqueYoutubeSongs = filterDuplicateSongs(youtubeSongs, excludeIds, baseSongs)
    .slice(0, requestedCount);

  logger.info(`[resolveAISearchSuggestions] Resolved YouTube videos: ${uniqueYoutubeSongs.length}`);
  return uniqueYoutubeSongs;
}

function buildAISearchPrompt(searchQuery, candidateCount, baseSongs = []) {
  return SEARCH_PROMPT_TEMPLATE
    .replace('{{SONG_COUNT}}', candidateCount)
    .replace('{{SEARCH_QUERY}}', JSON.stringify(searchQuery))
    .replace('{{EXCLUDED_TRACKS}}', getExcludedTrackList(baseSongs) || 'None');
}

// AI Recommendation Part
async function getAIRecommendations(channel, song_count, baseSongs = []) {
  const excludedTracks = getExcludedTrackList(baseSongs);
  const recommendationPrompt = RECOMMENDATION_PROMPT_TEMPLATE
    .replace('{{SONG_COUNT}}', song_count)
    .replace('{{LANGUAGE}}', (Array.isArray(channel.language) ? channel.language : [channel.language]).join(', ').toUpperCase())
    .replace('{{DESCRIPTION}}', channel.description)
    .replace('{{GENRES}}', (Array.isArray(channel.genre) ? channel.genre : [channel.genre]).join(', '))
    .replace('{{EXCLUDED_TRACKS}}', excludedTracks || 'None');

  return aiHelpers.getAIRecommendationsGemini(recommendationPrompt, channel.name);
}

function getExcludedTrackList(songs = []) {
  return [...new Set(
    (songs || [])
      .map((song) => `${song.artist || ''} - ${song.title || ''}`.trim())
      .filter(Boolean)
  )].slice(0, 100).join(', ');
}

const getFreshAISuggestions = async (channel, excludeIds = [], count = DEFAULT_SONG_COUNT) => {
  const requestedCount = Number(count);
  if (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > 50) {
    const error = new Error('count must be an integer between 1 and 50');
    error.statusCode = 400;
    throw error;
  }

  const suggestions = await getUniqueAISuggestions(
    channel,
    excludeIds,
    [],
    requestedCount
  );

  const { baseGenres, baseLangs } = normalizeBaseFields(channel);
  const savedSongs = await Promise.all(
    suggestions.map((suggestion) => upsertYouTubeSong(suggestion, baseGenres, baseLangs))
  );

  return savedSongs
    .filter(Boolean)
    .map((song) => song.toObject?.() || { ...song });
};

module.exports = {
  addAISuggestionsIfNeeded,
  getFreshAISuggestions,
  getAISearchPlan,
  resolveAISearchSuggestions,
  buildAISearchPrompt,
  filterAISuggestions,
};
