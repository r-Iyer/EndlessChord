const assert = require('node:assert/strict');
const test = require('node:test');
const { Song } = require('../models/Song');
const {
  blendSearchResults,
  getSearchAISongCount,
  isRelevantDatabaseSong,
  mergeDatabaseSearchResults,
  normalizeSearchQuery,
  searchSongsInDb,
  searchSongsForTerms,
} = require('../utils/searchUtils');
const {
  filterSemanticSearchDuplicates,
  isExactSongTitleQuery,
} = require('../utils/songUtils');

test('normalizes natural-language artist queries for database search', () => {
  assert.equal(normalizeSearchQuery('Get me Atif Songs'), 'atif');
  assert.equal(normalizeSearchQuery('Songs from Dhurandhar'), 'dhurandhar');
  assert.equal(normalizeSearchQuery('Song for You'), 'song for you');
});

test('accepts one-character spelling differences but rejects unrelated database results', () => {
  assert.equal(
    isRelevantDatabaseSong('Kasariya', {
      title: 'Kesariya',
      artist: 'Arijit Singh',
      album: 'Brahmastra',
    }),
    true
  );
  assert.equal(
    isRelevantDatabaseSong('Kasariya', {
      title: 'Dhurandhar',
      artist: 'Shashwat Singh',
      album: 'Dhurandhar',
    }),
    false
  );
});

test('preserves meaningful words in a song title during database relevance checks', () => {
  assert.equal(
    isRelevantDatabaseSong('Song for You', {
      title: 'A Song for You',
      artist: 'The Carpenters',
    }),
    true
  );
  assert.equal(
    isRelevantDatabaseSong('Song for You', {
      title: 'You',
      artist: 'Atif Aslam',
    }),
    false
  );
});

test('database search includes one-edit typo matching for meaningful terms', async () => {
  const originalAggregate = Song.aggregate;
  let pipeline;
  Song.aggregate = (stages) => {
    pipeline = stages;
    return { exec: async () => [] };
  };

  try {
    await searchSongsInDb('Kasariya', ['queued-video']);
    const searchStage = pipeline[0].$search;
    const clauses = searchStage.compound.should;
    const exactPhrase = clauses.find((clause) => clause.phrase);
    const fuzzySearch = clauses.find((clause) => clause.compound);

    assert.equal(exactPhrase.phrase.query, 'kasariya');
    assert.equal(
      fuzzySearch.compound.must[0].text.fuzzy.maxEdits,
      1
    );
    assert.equal(
      fuzzySearch.compound.must[0].text.fuzzy.prefixLength,
      1
    );
    assert.deepEqual(pipeline[1], { $match: { videoId: { $nin: ['queued-video'] } } });
  } finally {
    Song.aggregate = originalAggregate;
  }
});

test('semantic search terms expand database queries and merge duplicate tracks', async () => {
  const originalAggregate = Song.aggregate;
  const searchedTerms = [];
  const atifSong = {
    title: 'Tera Hone Laga Hoon',
    artist: 'Atif Aslam',
    videoId: 'atif-song',
    score: 10,
  };
  Song.aggregate = (pipeline) => {
    const query = pipeline[0].$search.compound.should[0].phrase.query;
    searchedTerms.push(query);
    const results = query === 'atif aslam'
      ? [atifSong]
      : [atifSong, {
        title: 'Aadat',
        artist: 'Atif Aslam',
        videoId: 'aatif-song',
        score: 8,
      }];
    return { exec: async () => results };
  };

  try {
    const expandedSongs = await searchSongsForTerms(['Atif Aslam', 'Atif']);
    assert.deepEqual(searchedTerms.sort(), ['atif', 'atif aslam']);
    assert.deepEqual(expandedSongs.map((song) => song.videoId), ['atif-song', 'aatif-song']);

    const mergedSongs = mergeDatabaseSearchResults([
      [atifSong],
      [{ ...atifSong, videoId: 'duplicate-upload', score: 5 }],
    ]);
    assert.deepEqual(mergedSongs.map((song) => song.videoId), ['atif-song']);
  } finally {
    Song.aggregate = originalAggregate;
  }
});

test('search deduplicates upload variants and identifies exact track-title queries', () => {
  const officialUpload = {
    title: 'Dilruba Dilnasheen (Full Video Song) | Saregama Music',
    artist: 'Saregama Music',
    videoId: 'official-upload',
    youtubeMetadata: { channelTitle: 'Saregama Music' },
  };
  const duplicateUpload = {
    title: 'Dilruba Dilnasheen - Official Music Video | Tips Music',
    artist: 'Tips Music',
    videoId: 'duplicate-upload',
    youtubeMetadata: { channelTitle: 'Tips Music' },
  };

  assert.equal(isExactSongTitleQuery('Dilruba Dilnasheen', officialUpload), true);
  assert.equal(
    isExactSongTitleQuery('Dhurandhar', {
      title: 'Dhurandhar Title Track',
      artist: 'Composer',
      album: 'Dhurandhar',
    }),
    false
  );
  assert.deepEqual(
    filterSemanticSearchDuplicates([officialUpload, duplicateUpload])
      .map((song) => song.videoId),
    ['official-upload']
  );
});

test('search blend targets 60 percent database and 40 percent new songs when possible', () => {
  const databaseSongs = Array.from({ length: 10 }, (_, index) => ({
    title: `Database Song ${index + 1}`,
    artist: 'Database Artist',
    videoId: `database-${index + 1}`,
  }));
  const aiSongs = Array.from({ length: 4 }, (_, index) => ({
    title: `New Song ${index + 1}`,
    artist: 'New Artist',
    videoId: `new-${index + 1}`,
  }));

  assert.equal(getSearchAISongCount(databaseSongs.length), 4);
  const blendedSongs = blendSearchResults(databaseSongs, aiSongs);
  assert.equal(blendedSongs.length, 10);
  assert.equal(blendedSongs.filter((song) => song.videoId.startsWith('database-')).length, 6);
  assert.equal(blendedSongs.filter((song) => song.videoId.startsWith('new-')).length, 4);
});

test('search blend fills missing AI results with additional database songs', () => {
  const databaseSongs = Array.from({ length: 10 }, (_, index) => ({
    title: `Database Song ${index + 1}`,
    artist: 'Database Artist',
    videoId: `database-${index + 1}`,
  }));
  const aiSongs = [{
    title: 'New Song',
    artist: 'New Artist',
    videoId: 'new-song',
  }];

  const blendedSongs = blendSearchResults(databaseSongs, aiSongs);
  assert.equal(blendedSongs.length, 10);
  assert.equal(blendedSongs.filter((song) => song.videoId.startsWith('database-')).length, 9);
  assert.equal(blendedSongs.filter((song) => song.videoId.startsWith('new-')).length, 1);
});

test('search blend uses AI results when the database has too few matches', () => {
  const databaseSongs = [{
    title: 'Database Song',
    artist: 'Database Artist',
    videoId: 'database-song',
  }];
  const aiSongs = Array.from({ length: 9 }, (_, index) => ({
    title: `New Song ${index + 1}`,
    artist: 'New Artist',
    videoId: `new-${index + 1}`,
  }));

  assert.equal(getSearchAISongCount(databaseSongs.length), 9);
  assert.equal(blendSearchResults(databaseSongs, aiSongs).length, 10);
});
