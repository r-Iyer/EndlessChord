const { getFavoriteSongIdsFromDb } = require('../helpers/userHelpers');

const loadFavoriteSongIds = async (req, res, next) => {
  try {
    res.locals.favoriteSongIds = await getFavoriteSongIdsFromDb(req.user?.id);
    return next();
  } catch (error) {
    return next(error);
  }
};

const withFavoriteStatus = (songs, favoriteSongIds = []) => {
  const favoriteIds = new Set(favoriteSongIds);
  const addStatus = (song) => {
    const plainSong = typeof song.toObject === 'function' ? song.toObject() : song;
    return {
      ...plainSong,
      isFavorite: favoriteIds.has(plainSong._id?.toString()),
    };
  };

  if (Array.isArray(songs)) return songs.map(addStatus);
  return songs ? addStatus(songs) : songs;
};

module.exports = { loadFavoriteSongIds, withFavoriteStatus };
