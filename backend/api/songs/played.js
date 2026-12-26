const express = require('express');
const { optionalAuth } = require('../../utils/authUtils');
const { handleError, sendResponse } = require('../../utils/handlerUtils');
const logger = require('../../utils/loggerUtils');
const { updateGlobalSongAction, updateUserHistory } = require('../../helpers/historyHelpers');
const router = express.Router();

router.post('/', optionalAuth, async (req, res) => {
  logger.debug('[ROUTE] POST /api/songs/played');
  
  try {
    const { songIds, action = 'played' } = req.body;
    const userId = req.user?.id;
    
    if (!songIds || !Array.isArray(songIds) || songIds.length === 0) {
      return sendResponse(res, { message: 'Invalid request. songIds array is required.' }, 400);
    }
    if (!['completed', 'skipped', 'played'].includes(action)) {
      return sendResponse(res, { message: 'action must be completed, skipped, or played.' }, 400);
    }
    
    const updateResults = await Promise.all(
      songIds.map(async (songId) => {
        try {
          logger.debug('[ROUTE] POST /api/songs/played — Updating Global Song Play Count and Last Played');
          const globalResult = await updateGlobalSongAction(songId, action);
          if (!globalResult.success) {
            return {
              id: songId,
              success: false,
              globalUpdate: false,
              userHistoryUpdate: false,
              message: globalResult.message,
            };
          }
          
          const historyResult = userId
            ? await updateUserHistory(userId, songId)
            : { userHistoryUpdate: false, message: 'User not logged in' };
          
          return {
            id: songId,
            success: !userId || historyResult.userHistoryUpdate,
            globalUpdate: true,
            userHistoryUpdate: historyResult.userHistoryUpdate,
            message: historyResult.message
          };                    
        } catch (error) {
          logger.error(`[ERROR] Failed to update song ${songId}:`, error);
          return { 
            id: songId, 
            success: false, 
            globalUpdate: false,
            userHistoryUpdate: false,
            message: error.message 
          };
        }
      })
    );
    
    const userHistoryUpdates = updateResults.filter(r => r.userHistoryUpdate).length;
    if (userId) {
      logger.info(`[ROUTE] POST /api/songs/played — Updated history for ${userHistoryUpdates} songs for user ${req.user.name}`);
    }
    
    sendResponse(res, { success: true, updates: updateResults });
  } catch (error) {
    handleError(res, error, '/api/songs/played');
  }
});

module.exports = router;
