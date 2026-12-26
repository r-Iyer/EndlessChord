const express = require('express');
const { handleError, sendResponse } = require('../../utils/handlerUtils');
const { requireUser } = require('../../utils/authUtils');
const { getUserFavorites, addSongToFavorites, removeSongFromFavorites } = require('../../helpers/userHelpers')
const logger = require('../../utils/loggerUtils');

const router = express.Router();

// Add to favorites
router.post('/', requireUser, async (req, res) => {
  logger.info('[ROUTE] POST /api/favorites');
  
  try {
    const { songId } = req.body;

    const user = await addSongToFavorites(req.user.id, songId);

    if (!user) {
      logger.warn('[WARN] User not found:', req.user.id);
      return sendResponse(res, { error: 'User not found' }, 404);
    }

    logger.info(`[ROUTE] POST /api/favorites — Added song ${songId} to user ${req.user.id}'s favorites`);
    sendResponse(res, user.favorites);
  } catch (error) {
    handleError(res, error, '/api/favorites');
  }
});

// Remove from favorites
router.delete('/:songId', requireUser, async (req, res) => {
  logger.info(`[ROUTE] DELETE /api/favorites/${req.params.songId}`);
  
  try {
    const { songId } = req.params;

    const user = await removeSongFromFavorites(req.user.id, songId);

    if (!user) {
      logger.warn('[WARN] User not found:', req.user.id);
      return sendResponse(res, { error: 'User not found' }, 404);
    }

    sendResponse(res, user.favorites);
  } catch (error) {
    handleError(res, error, `/api/favorites/${req.params.songId}`);
  }
});

// Get favorites
router.get('/', requireUser, async (req, res) => {
  logger.info('[ROUTE] GET /api/favorites');
  try {
    const favorites = await getUserFavorites(req.user.id);

    if (!favorites) {
      logger.warn('[WARN] Favorites not found or empty for user:', userId);
      return sendResponse(res, []);
    }

    logger.info(`[ROUTE] GET /api/favorites — Returning ${favorites.length} songs`);

    sendResponse(res, favorites.map((song) => ({ ...song, isFavorite: true })));
  } catch (error) {
    logger.error('[Favorites Error]', error);
    handleError(res, error, '/api/favorites');
  }
});

module.exports = router;
