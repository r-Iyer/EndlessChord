import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterUniqueSongs,
  getRelatedSearchQuery,
} from '../src/utils/songUtils.js';

test('deduplicates tracks across video IDs using normalized artist and title', () => {
  const results = filterUniqueSongs([
    { videoId: 'one', title: 'Kesariya', artist: 'Arijit Singh' },
    { videoId: 'two', title: 'KESARIYA!', artist: 'Arijit Singh' },
    { videoId: 'three', title: 'Kesariya', artist: 'Pritam' },
  ]);

  assert.deepEqual(results.map((song) => song.videoId), ['one', 'three']);
});

test('excludes previously seen videos and tracks from later search batches', () => {
  const results = filterUniqueSongs([
    { videoId: 'seen-video', title: 'Song A', artist: 'Artist A' },
    { videoId: 'alternate-video', title: 'Song A', artist: 'Artist A' },
    { videoId: 'new-video', title: 'Song B', artist: 'Artist B' },
  ], {
    excludeIds: ['seen-video'],
    seenTrackKeys: ['artist a|song a'],
  });

  assert.deepEqual(results.map((song) => song.videoId), ['new-video']);
});

test('uses available genres or a semantic related-search query when exhausted', () => {
  assert.equal(
    getRelatedSearchQuery([{ genre: ['Bollywood, Romantic'] }], 'Dhurandhar'),
    'Bollywood Romantic songs'
  );
  assert.equal(
    getRelatedSearchQuery([], 'Dhurandhar'),
    'similar songs to Dhurandhar'
  );
});
