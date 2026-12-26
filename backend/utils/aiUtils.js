const {
  MINIMUM_SONG_COUNT,
  DEFAULT_SONG_COUNT,
  SONG_PATH,
  INITIAL_LOAD,
  INITIAL_SONG_COUNT,
  RECOMMENDATION_PROMPT_TEMPLATE
} = require('../config/constants');
const { upsertSuggestionSong, rankSongsGlobally, shuffle } = require('./songUtils');
const { normalizeBaseFields } = require('./channelUtils.js');
const { getYouTubeVideoDetails } = require('./youtubeUtils');
const { getAIRecommendationsGemini } = require('../helpers/aiHelpers');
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
      upsertSuggestionSong(suggestion, baseGenres, baseLangs)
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
  const seenVideoIds = new Set(excludeIds);
  const seenTracks = new Set(baseSongs.map(getTrackKey).filter(Boolean));

  return (aiSuggestions || []).filter((song) => {
    if (typeof song?.title !== 'string' || typeof song?.artist !== 'string') return false;
    if (!song.title.trim() || !song.artist.trim()) return false;

    const trackKey = getTrackKey(song);
    if (trackKey && seenTracks.has(trackKey)) return false;
    if (song.videoId && seenVideoIds.has(song.videoId)) return false;

    if (trackKey) seenTracks.add(trackKey);
    if (song.videoId) seenVideoIds.add(song.videoId);
    return true;
  });
}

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

//Get AI suggestions and fetch YouTube video details
async function getAISuggestions(channel, song_count, excludeIds = [], baseSongs = []) {
  const recommendedSongs = await getAIRecommendations(channel, song_count, baseSongs);
  const uniqueCandidates = filterAISuggestions(recommendedSongs, [], baseSongs);
  const youtubeSongs = await getYouTubeVideoDetails(uniqueCandidates);
  const uniqueYoutubeSongs = filterAISuggestions(youtubeSongs, excludeIds, baseSongs);
  logger.info(`[getAISuggestions] Resolved YouTube videos: ${uniqueYoutubeSongs.length}`);
  return uniqueYoutubeSongs;
}

// AI Recommendation Part
async function getAIRecommendations(channel, song_count, baseSongs = []) {
  const excludedTracks = [...new Set(
    (baseSongs || [])
      .map((song) => `${song.artist || ''} - ${song.title || ''}`.trim())
      .filter(Boolean)
  )].slice(0, 100).join(', ');
  const recommendationPrompt = RECOMMENDATION_PROMPT_TEMPLATE
    .replace('{{SONG_COUNT}}', song_count)
    .replace('{{LANGUAGE}}', (Array.isArray(channel.language) ? channel.language : [channel.language]).join(', ').toUpperCase())
    .replace('{{DESCRIPTION}}', channel.description)
    .replace('{{GENRES}}', (Array.isArray(channel.genre) ? channel.genre : [channel.genre]).join(', '))
    .replace('{{EXCLUDED_TRACKS}}', excludedTracks || 'None')
    .replace('{{SEARCH_QUERY}}', channel.name === '' ? channel.description : 'None');

  return getAIRecommendationsGemini(recommendationPrompt, channel.name);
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
    suggestions.map((suggestion) => upsertSuggestionSong(suggestion, baseGenres, baseLangs))
  );

  const seenVideoIds = new Set();
  return savedSongs
    .filter(Boolean)
    .map((song) => song.toObject?.() || { ...song })
    .filter((song) => {
      if (seenVideoIds.has(song.videoId)) return false;
      seenVideoIds.add(song.videoId);
      return !excludeIds.includes(song.videoId);
    })
    .slice(0, requestedCount);
};

module.exports = { addAISuggestionsIfNeeded, getFreshAISuggestions, filterAISuggestions };
