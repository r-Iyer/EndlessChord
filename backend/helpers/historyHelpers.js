const { Song } = require('../models/Song');
const { getUserByIdFromDb, saveUserToDb } = require('./userHelpers');
const logger = require('../utils/loggerUtils');

const updateGlobalSongAction = async (songId, action) => {
  if (!['completed', 'skipped', 'played'].includes(action)) {
    return { id: songId, success: false, message: 'Invalid action' };
  }

  const update = {
    $inc: { playCount: 1 },
    $set: { lastPlayed: new Date() },
  };

  if (action === 'completed') {
    update.$inc.completedCount = 1;
    update.$set.lastCompletedAt = new Date();
  } else if (action === 'skipped') {
    update.$inc.skippedCount = 1;
  }

  const song = await Song.findByIdAndUpdate(songId, update, {
    returnDocument: 'after',
  });

  if (!song) {
    return { id: songId, success: false, message: 'Song not found' };
  }
  return { id: songId, success: true };
};

const updateUserHistory = async (userId, songId) => {
  if (!userId) {
    logger.warn('[updateUserHistory] No userId provided');
    return {
      userHistoryUpdate: false,
      message: 'User not logged in',
    };
  }

  try {
    const user = await getUserByIdFromDb(userId);
    if (!user) {
      logger.warn(`[updateUserHistory] User not found: ${userId}`);
      return {
        userHistoryUpdate: false,
        message: 'User not found',
      };
    }

    const existingEntry = user.history.find(
      (entry) => entry.songId.toString() === songId
    );

    if (existingEntry) {
      existingEntry.playCount += 1;
      existingEntry.playedAt = new Date();
    } else {
      user.history.push({
        songId,
        playedAt: new Date(),
        playCount: 1,
      });
    }

    await saveUserToDb(user);
    return {
      userHistoryUpdate: true,
      message: 'User history updated successfully',
    };
  } catch (error) {
    logger.error(`[updateUserHistory] Error updating history for user ${userId}:`, error);
    return {
      userHistoryUpdate: false,
      message: 'Error updating user history',
    };
  }
};

module.exports = { updateGlobalSongAction, updateUserHistory };
