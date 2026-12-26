const express = require('express');
const { addAISuggestionsIfNeeded, getFreshAISuggestions } = require('../../utils/aiUtils');
const { parseExcludeIds, getSongsWithExclusions } = require('../../utils/songUtils');
const { optionalAuth } = require('../../utils/authUtils');
const { handleError, sendResponse } = require('../../utils/handlerUtils');
const { loadFavoriteSongIds, withFavoriteStatus } = require('../../utils/userUtils');
const { getChannelsInDbById } = require('../../helpers/channelHelpers');
const logger = require('../../utils/loggerUtils');
const { getSongByVideoIdFromDb } = require('../../helpers/songHelpers');
const { SONG_PATH } = require('../../config/constants');

const router = express.Router();

router.post('/ai/:channelId', optionalAuth, async (req, res) => {
  logger.info(`[ROUTE] POST /api/songs/ai/${req.params.channelId}`);
  try {
    const channel = await getChannelsInDbById(req.params.channelId);
    if (!channel) {
      return sendResponse(res, { message: 'Channel not found' }, 404);
    }

    const excludeVideoIds = [
      ...parseExcludeIds(req.body?.excludeIds),
      ...parseExcludeIds(req.query.excludeIds),
    ];
    const count = req.body?.count ?? req.query.count;
    const songs = await getFreshAISuggestions(channel, [...new Set(excludeVideoIds)], count);

    logger.info(`[ROUTE] POST /api/songs/ai/${req.params.channelId} — AI-only songs: ${songs.length}`);
    sendResponse(res, songs);
  } catch (error) {
    handleError(res, error, `/api/songs/ai/${req.params.channelId}`, error.statusCode || 500);
  }
});

router.get('/song/:videoId', optionalAuth, loadFavoriteSongIds, async (req, res) => {
  const { videoId } = req.params;
  const userName = req.user?.name;

  logger.info(`[ROUTE] GET /api/song/${videoId} — User: ${userName}`);

  try {
    // 1. Fetch song from database by videoId
    const song = await getSongByVideoIdFromDb(videoId);

    if (!song) {
      logger.warn(`[ROUTE] GET /api/song/${videoId} — Song not found`);
      return sendResponse(res, { message: 'Song not found' }, 404);
    }

    logger.info(`[ROUTE] GET /api/song/${videoId} — Found song: ${song.title}`);

    // 3. Return the song
    sendResponse(res, withFavoriteStatus(song, res.locals.favoriteSongIds));
  } catch (error) {
    handleError(res, error, `/api/song/${videoId}`);
  }
});

router.get('/:channelId', optionalAuth, loadFavoriteSongIds, async (req, res) => {
  const { source } = req.query;
  const entity = SONG_PATH;
  const userName = req.user?.name;

  logger.info(`[ROUTE] GET /api/songs/${req.params.channelId} — Source: ${source} — User: ${userName}`);

  try {
    const channel = await getChannelsInDbById(req.params.channelId);
    if (!channel) {
      return sendResponse(res, { message: 'Channel not found' }, 404);
    }

    const excludeVideoIds = parseExcludeIds(req.query.excludeIds);
    const allExcludeVideoIds = [...new Set(excludeVideoIds)];

    // Get songs with exclusions
    let songs = await getSongsWithExclusions(channel, allExcludeVideoIds, source, entity);

    logger.info(`[ROUTE] GET /api/songs/${req.params.channelId} — Found ${songs.length} matching songs in database`);

    // Append AI suggestions if needed
    let { songs: updatedSongs, aiSuggestionsAdded } = await addAISuggestionsIfNeeded(
      songs,
      channel,
      allExcludeVideoIds,
      source,
      entity
    );

    logger.info(`[ROUTE] GET /api/songs/${req.params.channelId} — Returning ${updatedSongs.length} songs for channel ${channel.name}`);
    logger.info(`[ROUTE] GET /api/songs/${req.params.channelId} — AI Suggestions added: ${aiSuggestionsAdded}`);

    sendResponse(res, withFavoriteStatus(updatedSongs, res.locals.favoriteSongIds));
  } catch (error) {
    handleError(res, error, `/api/songs/${req.params.channelId}`, error.statusCode || 500);
  }
});

module.exports = router;
