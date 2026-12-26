const mongoose = require('mongoose');
const User = require('../models/User');
const { Song } = require('../models/Song');

/**
* Fetch full user document by ID
* @param {string} userId
* @returns {Promise<Object|null>}
*/
const getUserByIdFromDb = async (userId) => {
  return User.findById(userId);
};

/**
* Save user document to the database
* @param {Object} user - user document
*/
const saveUserToDb = async (user) => {
  return user.save();
};

/**
* Get favorite song IDs for a user from the database.
* @param {string} userId - The user's ID
* @returns {Promise<Array<string>>} Array of song ID strings
*/
const getFavoriteSongIdsFromDb = async (userId) => {
  if (!userId) return [];

  const user = await User.findById(userId)
    .select('favorites')
    .lean(); // returns plain JS object
  return (user?.favorites || [])
    .map(({ songId }) => songId?.toString())
    .filter(Boolean);
};

async function getUserFavorites(userId) {
  
  const user = await User.findById(userId)
  .populate({
    path: 'favorites.songId',
    select: 'videoId title artist composer album year genre language playCount lastPlayed'
  });
  
  if (!user) {
    return null;
  }
  
  // Sort favorites array by addedAt descending
  const sortedFavorites = user.favorites
  .slice()
  .sort((a, b) => b.addedAt - a.addedAt)
  .filter(fav => fav.songId && typeof fav.songId.toObject === 'function');
  
  return sortedFavorites.map(fav => ({
    ...fav.songId.toObject(),
    addedAt: fav.addedAt,
  }));
}

/**
* Add a song to the user's favorites.
* @param {string} userId
* @param {string} songId
* @returns {Promise<Object|null>} Updated user document with populated favorites
*/
const addSongToFavorites = async (userId, songId) => {
  if (!mongoose.Types.ObjectId.isValid(songId)) {
    throw new Error('Invalid song ID');
  }

  const songObjectId = new mongoose.Types.ObjectId(songId);
  const user = await User.findOneAndUpdate(
    { _id: userId, 'favorites.songId': { $ne: songObjectId } },
    { $push: { favorites: { songId: songObjectId, addedAt: new Date() } } },
    { returnDocument: 'after', select: 'favorites' }
  );

  if (!user) {
    const existingUser = await User.findById(userId).select('favorites');
    if (!existingUser) throw new Error('User not found');
    return existingUser.populate('favorites.songId');
  }

  await Song.findByIdAndUpdate(songObjectId, { $inc: { favoriteCount: 1 } });
  return user.populate('favorites.songId');
};

/**
* Remove a song from the user's favorites.
* @param {string} userId
* @param {string} songId
* @returns {Promise<Object|null>} Updated user document with populated favorites
*/
const removeSongFromFavorites = async (userId, songId) => {
  if (!mongoose.Types.ObjectId.isValid(songId)) {
    throw new Error('Invalid song ID');
  }

  const songObjectId = new mongoose.Types.ObjectId(songId);
  const user = await User.findOneAndUpdate(
    { _id: userId, 'favorites.songId': songObjectId },
    { $pull: { favorites: { songId: songObjectId } } },
    { returnDocument: 'after', select: 'favorites' }
  );

  if (!user) {
    const existingUser = await User.findById(userId).select('favorites');
    if (!existingUser) throw new Error('User not found');
    return existingUser.populate('favorites.songId');
  }

  await Song.findByIdAndUpdate(
    songObjectId,
    [
      {
        $set: {
          favoriteCount: {
            $max: [
              { $subtract: [{ $ifNull: ['$favoriteCount', 0] }, 1] },
              0,
            ],
          },
        },
      },
    ]
  );

  return user.populate('favorites.songId');
};

module.exports = {
  getUserByIdFromDb,
  saveUserToDb,
  getFavoriteSongIdsFromDb,
  getUserFavorites,
  addSongToFavorites,
  removeSongFromFavorites,
};
