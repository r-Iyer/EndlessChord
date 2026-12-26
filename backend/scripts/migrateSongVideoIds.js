require('dotenv').config();

const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { Song } = require('../models/Song');
const User = require('../models/User');
const Album = require('../models/Album');

const applyChanges = process.argv.includes('--apply');
const videoIdIndex = {
  key: { videoId: 1 },
  options: {
    unique: true,
    name: 'videoId_unique',
    partialFilterExpression: { videoId: { $type: 'string' } },
  },
};

const asObjectId = (id) => new mongoose.Types.ObjectId(id);

const mergeDate = (left, right, chooseLatest) => {
  if (!left) return right;
  if (!right) return left;
  return chooseLatest
    ? (left > right ? left : right)
    : (left < right ? left : right);
};

const remapUserReferences = async (idMap, session) => {
  const ids = [...idMap.keys()].map(asObjectId);
  const users = await User.find({
    $or: [
      { 'favorites.songId': { $in: ids } },
      { 'history.songId': { $in: ids } },
    ],
  }).session(session);

  for (const user of users) {
    const favorites = new Map();
    for (const entry of user.favorites || []) {
      const sourceId = entry.songId?.toString();
      if (!sourceId) continue;
      const songId = idMap.get(sourceId) || sourceId;
      const current = favorites.get(songId);
      if (!current) {
        favorites.set(songId, {
          songId: asObjectId(songId),
          addedAt: entry.addedAt,
        });
      } else {
        current.addedAt = mergeDate(current.addedAt, entry.addedAt, false);
      }
    }

    const history = new Map();
    for (const entry of user.history || []) {
      const sourceId = entry.songId?.toString();
      if (!sourceId) continue;
      const songId = idMap.get(sourceId) || sourceId;
      const current = history.get(songId);
      if (!current) {
        history.set(songId, {
          songId: asObjectId(songId),
          playedAt: entry.playedAt,
          playCount: entry.playCount || 0,
        });
      } else {
        current.playedAt = mergeDate(current.playedAt, entry.playedAt, true);
        current.playCount += entry.playCount || 0;
      }
    }

    user.favorites = [...favorites.values()];
    user.history = [...history.values()];
    await user.save({ session });
  }
};

const remapAlbumReferences = async (idMap, session) => {
  const ids = [...idMap.keys()].map(asObjectId);
  const albums = await Album.find({ 'songs.songId': { $in: ids } }).session(session);

  for (const album of albums) {
    const songs = new Map();
    for (const entry of album.songs || []) {
      const sourceId = entry.songId?.toString();
      if (!sourceId) continue;
      const songId = idMap.get(sourceId) || sourceId;
      const current = songs.get(songId);
      if (!current) {
        songs.set(songId, {
          songId: asObjectId(songId),
          addedAt: entry.addedAt,
        });
      } else {
        current.addedAt = mergeDate(current.addedAt, entry.addedAt, false);
      }
    }

    album.songs = [...songs.values()];
    await album.save({ session });
  }
};

const mergeSongDocuments = (songs) => {
  const keeper = songs[0];
  const mergeText = (field) => songs.find((song) => song[field])?.[field];
  const mergeArray = (field) => [...new Set(songs.flatMap((song) => song[field] || []))];
  const sum = (field) => songs.reduce((total, song) => total + Number(song[field] || 0), 0);

  keeper.title = mergeText('title');
  keeper.artist = mergeText('artist');
  keeper.composer = mergeText('composer');
  keeper.album = mergeText('album');
  keeper.year = mergeText('year');
  keeper.genre = mergeArray('genre');
  keeper.language = mergeArray('language');
  keeper.playCount = sum('playCount');
  keeper.completedCount = sum('completedCount');
  keeper.skippedCount = sum('skippedCount');
  keeper.favoriteCount = sum('favoriteCount');
  keeper.lastPlayed = songs.reduce(
    (latest, song) => mergeDate(latest, song.lastPlayed, true),
    null
  );
  keeper.lastCompletedAt = songs.reduce(
    (latest, song) => mergeDate(latest, song.lastCompletedAt, true),
    null
  );
  return keeper;
};

const migrateDuplicateVideoIds = async (groups) => {
  for (const group of groups) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        const songs = await Song.find({ videoId: group._id })
          .sort({ _id: 1 })
          .session(session);
        if (songs.length < 2) return;

        const keeper = songs[0];
        const duplicateIds = songs.slice(1).map((song) => song._id);
        const idMap = new Map(duplicateIds.map((id) => [id.toString(), keeper._id.toString()]));

        await remapUserReferences(idMap, session);
        await remapAlbumReferences(idMap, session);

        mergeSongDocuments(songs);
        keeper.favoriteCount = await User.countDocuments({
          'favorites.songId': keeper._id,
        }).session(session);
        await keeper.save({ session });
        await Song.deleteMany({ _id: { $in: duplicateIds } }).session(session);
      });
    } finally {
      await session.endSession();
    }
  }
};

const main = async () => {
  await connectDB();
  const duplicateGroups = await Song.aggregate([
    { $match: { videoId: { $type: 'string' } } },
    { $group: { _id: '$videoId', ids: { $push: '$_id' }, count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
  ]);

  console.log(`Found ${duplicateGroups.length} duplicate videoId group(s).`);
  for (const group of duplicateGroups) {
    console.log(`${group._id}: ${group.count} records`);
  }

  if (!applyChanges) {
    console.log('Dry run only. Re-run with --apply after backing up the database to merge duplicates and create the unique index.');
    return;
  }

  await migrateDuplicateVideoIds(duplicateGroups);
  await Song.collection.createIndex(videoIdIndex.key, videoIdIndex.options);
  console.log('Duplicate song records merged and unique videoId index created.');
};

main()
  .catch((error) => {
    console.error('Song videoId migration failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
