const Album = require('../models/Album');

/**
 * Fetches all albums of a user.
 */
const getAlbumsByUser = async (userId) => {
  return Album.find({ userId })
    .sort({ updatedAt: -1 })
    .select('_id name description songs createdAt updatedAt');
};

/**
 * Fetches a single album by albumId and userId.
 */
const getAlbumByIdAndUser = async (albumId, userId) => {
  return Album.findOne({ _id: albumId, userId });
};

/**
 * Creates a new album for a user.
 */
const createAlbum = async (userId, { name, description, songIds }) => {
  const album = new Album({
    userId,
    name,
    description: description || '',
    songs: Array.isArray(songIds) ? songIds.map(songId => ({ songId })) : []
  });
  return album.save();
};

/**
 * Updates album name.
 */
const updateAlbumName = async (albumId, userId, name) => {
  return Album.findOneAndUpdate(
    { _id: albumId, userId },
    { name },
    { returnDocument: 'after' }
  );
};

/**
 * Deletes album by id and user.
 */
const deleteAlbumByIdAndUser = async (albumId, userId) => {
  return Album.findOneAndDelete({ _id: albumId, userId });
};

/**
 * Adds song to album if not already present.
 */
const addSongToAlbum = async (albumId, userId, songId) => {
  const album = await getAlbumByIdAndUser(albumId, userId);
  if (!album) return null;

  if (!album.songs.some(s => s.songId.toString() === songId)) {
    album.songs.push({ songId });
    await album.save();
  }
  return album;
};

/**
 * Removes song from album.
 */
const removeSongFromAlbum = async (albumId, userId, songId) => {
  const album = await getAlbumByIdAndUser(albumId, userId);
  if (!album) return null;

  album.songs = album.songs.filter(s => s.songId.toString() !== songId);
  await album.save();
  return album;
};

module.exports = {
  getAlbumsByUser,
  getAlbumByIdAndUser,
  createAlbum,
  updateAlbumName,
  deleteAlbumByIdAndUser,
  addSongToAlbum,
  removeSongFromAlbum
};
