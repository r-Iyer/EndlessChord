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
  filterSemanticSearchDuplicates,
  isShortVideoSong,
} = require('../../utils/songUtils');
const youtubeUtils = require('../../utils/youtubeUtils');
const {
  searchSongsInDb,
  searchSongsForTerms,
  mergeDatabaseSearchResults,
  normalizeSearchQuery,
  getSearchAISongCount,
  blendSearchResults,
  isExactSongTitleQuery,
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
    const initialDatabaseMatches = await searchSongsInDb(normalizedQuery, excludeIds);
    const initialDatabaseSongs = initialDatabaseMatches.filter((song) => (
      !song.youtubeMetadata || youtubeUtils.isApprovedMusicVideo(song)
    ));

    logger.info(
      `[ROUTE] GET /api/search — Found ${initialDatabaseSongs.length} trusted initial database matches`
    );

    const initialAISongCount = getSearchAISongCount(
      initialDatabaseSongs.length,
      INITIAL_SONG_COUNT
    );
    let aiPlan = { intent: 'other', databaseSearchTerms: [], genres: [], songs: [] };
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
    const expandedDatabaseMatches = await searchSongsForTerms(
      additionalSearchTerms,
      excludeIds
    );
    const expandedDatabaseSongs = expandedDatabaseMatches.filter((song) => (
      !song.youtubeMetadata || youtubeUtils.isApprovedMusicVideo(song)
    ));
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
    let youtubeQuerySongs = [];
    let youtubeQueryAttempted = false;
    if (songs.length < INITIAL_SONG_COUNT) {
      try {
        youtubeQueryAttempted = true;
        youtubeQuerySongs = await youtubeUtils.searchYouTubeForQuery(
          normalizedQuery,
          excludeIds
        );
      } catch (error) {
        logger.warn(
          `[ROUTE] GET /api/search — YouTube query fallback unavailable: ${error.message}`
        );
        if (songs.length === 0) throw error;
      }

      const youtubeSongsWithGenres = youtubeQuerySongs.map((song) => ({
        ...song,
        genre: song.genre?.length ? song.genre : (aiPlan.genres || []),
      }));
      const uniqueYouTubeSongs = filterSemanticSearchDuplicates(
        youtubeSongsWithGenres,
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

    const exactSearchCandidate = songs.find((song) => (
      isExactSongTitleQuery(normalizedQuery, song)
    ));
    const isExactTrackSearch = aiPlan.intent === 'track' || Boolean(exactSearchCandidate);
    const deduplicatedSongs = filterSemanticSearchDuplicates(songs, excludeIds);
    let exactSong = deduplicatedSongs.find((song) => (
      isExactSongTitleQuery(normalizedQuery, song)
    ));

    if (isExactTrackSearch || exactSong) {
      if (!youtubeQueryAttempted) {
        try {
          youtubeQueryAttempted = true;
          youtubeQuerySongs = await youtubeUtils.searchYouTubeForQuery(
            normalizedQuery,
            excludeIds
          );
        } catch (error) {
          logger.warn(
            `[ROUTE] GET /api/search — YouTube exact-track verification unavailable: ${error.message}`
          );
        }
      }

      const verifiedExactSong = youtubeQuerySongs.find((song) => (
        isExactSongTitleQuery(normalizedQuery, song)
      ));
      const selectedYoutubeSong = verifiedExactSong
        || (!exactSong && aiPlan.intent === 'track' ? youtubeQuerySongs[0] : null);
      if (selectedYoutubeSong) {
        const songWithKnownMetadata = {
          ...selectedYoutubeSong,
          artist: exactSong?.artist || exactSearchCandidate?.artist || selectedYoutubeSong.artist,
          composer: exactSong?.composer || exactSearchCandidate?.composer || selectedYoutubeSong.composer,
          album: exactSong?.album || exactSearchCandidate?.album || selectedYoutubeSong.album,
          year: exactSong?.year || exactSearchCandidate?.year || selectedYoutubeSong.year,
          genre: exactSong?.genre?.length
            ? exactSong.genre
            : exactSearchCandidate?.genre?.length
              ? exactSearchCandidate.genre
              : aiPlan.genres || selectedYoutubeSong.genre,
          language: exactSong?.language || exactSearchCandidate?.language || selectedYoutubeSong.language,
        };
        const savedSong = await upsertYouTubeSong(songWithKnownMetadata);
        const savedSongObject = savedSong?.toObject?.() || { ...songWithKnownMetadata };
        songs = [{ ...savedSongObject, ...songWithKnownMetadata, _id: savedSongObject._id }];
      } else {
        songs = exactSong && !isShortVideoSong(exactSong) ? [exactSong] : [];
      }
    } else {
      songs = deduplicatedSongs.slice(0, INITIAL_SONG_COUNT);
    }

    logger.info(`[ROUTE] GET /api/search — Returning ${songs.length} songs for query "${normalizedQuery}"`);
    
    sendResponse(res, withFavoriteStatus(songs, res.locals.favoriteSongIds));
  } catch (error) {
    handleError(res, error, '/api/search', error.statusCode || 500);
  }
});

module.exports = router;
