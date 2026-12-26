const test = require('node:test');
const assert = require('node:assert/strict');
const { rankSongsGlobally } = require('../utils/songUtils');
const { withFavoriteStatus } = require('../utils/userUtils');

const day = 24 * 60 * 60 * 1000;
const oldPlay = new Date(Date.now() - 30 * day);

test('global ranking accounts for favorites, completion, skips, and recency', () => {
  const songs = [
    { _id: 'favorite', lastPlayed: oldPlay, favoriteCount: 1 },
    { _id: 'completed', lastPlayed: oldPlay, completedCount: 1 },
    { _id: 'ordinary', lastPlayed: oldPlay },
    { _id: 'skipped', lastPlayed: oldPlay, skippedCount: 1 },
    { _id: 'recent', lastPlayed: new Date(Date.now() - 2 * day) },
  ];

  const rankedIds = rankSongsGlobally(songs, songs.length).songs.map(({ _id }) => _id);

  assert.deepEqual(rankedIds, ['favorite', 'completed', 'ordinary', 'skipped', 'recent']);
});

test('favorite status decorates either one song or a list without mutating input', () => {
  const favorite = { _id: 'favorite', title: 'Track' };
  const other = { _id: 'other', title: 'Other' };

  assert.deepEqual(withFavoriteStatus([favorite, other], ['favorite']), [
    { ...favorite, isFavorite: true },
    { ...other, isFavorite: false },
  ]);
  assert.deepEqual(withFavoriteStatus(favorite, ['favorite']), {
    ...favorite,
    isFavorite: true,
  });
  assert.equal(favorite.isFavorite, undefined);
});
