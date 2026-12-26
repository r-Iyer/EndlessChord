const express = require('express');
const { optionalAuth } = require('../../utils/authUtils');
const { handleError, sendResponse } = require('../../utils/handlerUtils');
const {
  getAISearchPlan,
  resolveAISearchSuggestions,
} = require('../../utils/aiUtils');
const {
  parseExcludeIds,
  upsertYouTubeSong,
  filterDuplicateSongs,
} = require('../../utils/songUtils');
const youtubeUtils = require('../../utils/youtubeUtils');
const {
  searchSongsInDb,
  searchSongsForTerms,
  mergeDatabaseSearchResults,
  normalizeSearchQuery,
  getSearchAISongCount,
  blendSearchResults,
} = require('../../utils/searchUtils');
const { INITIAL_SONG_COUNT } = require('../../config/constants');
const { loadFavoriteSongIds, withFavoriteStatus } = require('../../utils/userUtils');
const logger = require('../../utils/loggerUtils');

const router = express.Router();

router.get('/', optionalAuth, loadFavoriteSongIds, async (req, res) => {
  const { q: searchQuery, excludeIds: excludeIdsParam } = req.query;
  logger.info(`[ROUTE] GET /api/search — Query: ${searchQuery}`);

  try {
    if (typeof searchQuery !== 'string' || !searchQuery.trim()) {
      return sendResponse(res, { message: 'Search query is required' }, 400);
    }
    const normalizedQuery = searchQuery.trim();
    
    const excludeIds = parseExcludeIds(excludeIdsParam);

    // Find Songs with matching query in the database and exclude songs in current queue
    const initialDatabaseSongs = await searchSongsInDb(normalizedQuery, excludeIds);

    logger.info(`[ROUTE] GET /api/search — Found ${initialDatabaseSongs.length} initial database matches`);

    const initialAISongCount = getSearchAISongCount(
      initialDatabaseSongs.length,
      INITIAL_SONG_COUNT
    );
    let aiPlan = { databaseSearchTerms: [], songs: [] };
    if (initialAISongCount > 0) {
      try {
        aiPlan = await getAISearchPlan(
          normalizedQuery,
          initialAISongCount,
          initialDatabaseSongs
        );
        logger.info(
          `[ROUTE] GET /api/search — AI plan returned ${aiPlan.databaseSearchTerms.length} database terms and ${aiPlan.songs.length} song candidates`
        );
        if (aiPlan.songs.length === 0) {
          logger.warn(`[ROUTE] GET /api/search — Gemini returned no song candidates for "${normalizedQuery}"`);
        }
      } catch (error) {
        logger.warn(
          `[ROUTE] GET /api/search — AI search plan unavailable; using database matches: ${error.message}`
        );
      }
    }

    const additionalSearchTerms = aiPlan.databaseSearchTerms.filter(
      (term) => normalizeSearchQuery(term) !== normalizeSearchQuery(normalizedQuery)
    );
    const expandedDatabaseSongs = await searchSongsForTerms(
      additionalSearchTerms,
      excludeIds
    );
    const databaseSongs = mergeDatabaseSearchResults([
      initialDatabaseSongs,
      expandedDatabaseSongs,
    ]);
    const aiSongCount = getSearchAISongCount(databaseSongs.length, INITIAL_SONG_COUNT);
    let aiSongs = [];
    if (aiSongCount > 0 && aiPlan.songs.length > 0) {
      try {
        aiSongs = await resolveAISearchSuggestions(
          aiPlan.songs,
          aiSongCount,
          excludeIds,
          databaseSongs
        );
      } catch (error) {
        logger.warn(
          `[ROUTE] GET /api/search — AI candidates unavailable; using database matches: ${error.message}`
        );
      }
    }

    const savedAISongs = await Promise.all(
      aiSongs.map((song) => upsertYouTubeSong(song))
    );
    const persistedAISongs = savedAISongs.map((song) => song.toObject?.() || { ...song });
    let songs = blendSearchResults(databaseSongs, persistedAISongs, INITIAL_SONG_COUNT);
    if (songs.length < INITIAL_SONG_COUNT) {
      let youtubeSongs = [];
      try {
        youtubeSongs = await youtubeUtils.searchYouTubeForQuery(
          normalizedQuery,
          excludeIds
        );
      } catch (error) {
        logger.warn(
          `[ROUTE] GET /api/search — YouTube query fallback unavailable: ${error.message}`
        );
        if (songs.length === 0) throw error;
      }

      const uniqueYouTubeSongs = filterDuplicateSongs(
        youtubeSongs,
        excludeIds,
        songs
      ).slice(0, INITIAL_SONG_COUNT - songs.length);
      const savedYouTubeSongs = await Promise.all(
        uniqueYouTubeSongs.map((song) => upsertYouTubeSong(song))
      );
      const persistedYouTubeSongs = savedYouTubeSongs
        .filter(Boolean)
        .map((song) => song.toObject?.() || { ...song });
      songs = [
        ...songs,
        ...persistedYouTubeSongs,
      ];
      logger.info(
        `[ROUTE] GET /api/search — YouTube query fallback added ${persistedYouTubeSongs.length} songs`
      );
    }
    logger.info(`[ROUTE] GET /api/search — Returning ${songs.length} songs for query "${normalizedQuery}"`);
    
    sendResponse(res, withFavoriteStatus(songs, res.locals.favoriteSongIds));
  } catch (error) {
    handleError(res, error, '/api/search', error.statusCode || 500);
  }
});

module.exports = router;
