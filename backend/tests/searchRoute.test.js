const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');
const authUtils = require('../utils/authUtils');
const aiUtils = require('../utils/aiUtils');
const songUtils = require('../utils/songUtils');
const searchUtils = require('../utils/searchUtils');
const youtubeUtils = require('../utils/youtubeUtils');
const userUtils = require('../utils/userUtils');

test('search fills missing results with direct YouTube query results', async () => {
  let fallbackArguments;
  const originalOfficialChannelIds = process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS;
  process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS = 'trusted-test-channel-id';
  const modules = [
    [authUtils, 'optionalAuth', (_req, _res, next) => next()],
    [aiUtils, 'getAISearchPlan', async () => ({
      intent: 'other',
      databaseSearchTerms: [],
      genres: ['Bollywood'],
      songs: [],
    })],
    [songUtils, 'upsertYouTubeSong', async (song) => ({
      toObject: () => ({ ...song }),
    })],
    [searchUtils, 'searchSongsInDb', async () => [{
      title: 'Dhurandhar fan upload',
      artist: 'Random Uploads',
      videoId: 'untrusted-cached-video',
      youtubeMetadata: {
        channelId: 'untrusted-cache-channel-id',
        channelTitle: 'Random Uploads',
      },
    }]],
    [searchUtils, 'searchSongsForTerms', async () => []],
    [youtubeUtils, 'searchYouTubeForQuery', async (...args) => {
      fallbackArguments = args;
      return [{
        title: 'Dhurandhar Song',
        artist: 'Music Label',
        videoId: 'youtube-song',
        videoURL: 'https://www.youtube.com/watch?v=youtube-song',
        youtubeMetadata: { channelTitle: 'Music Label' },
      }];
    }],
    [userUtils, 'loadFavoriteSongIds', (_req, res, next) => {
      res.locals.favoriteSongIds = [];
      next();
    }],
  ];
  const originals = modules.map(([module, name]) => [module, name, module[name]]);
  const routePath = require.resolve('../api/search/search');
  let server;

  for (const [module, name, replacement] of modules) {
    module[name] = replacement;
  }
  delete require.cache[routePath];

  try {
    const app = express();
    app.use('/api/search', require('../api/search/search'));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });

    const url = new URL(`http://127.0.0.1:${server.address().port}/api/search`);
    url.searchParams.set('q', 'dhurandhar');
    url.searchParams.set('excludeIds', JSON.stringify(['queued-song']));
    const response = await fetch(url);
    const songs = await response.json();

    assert.equal(response.status, 200);
    assert.equal(songs.length, 1);
    assert.equal(songs[0].videoId, 'youtube-song');
    assert.deepEqual(songs[0].genre, ['Bollywood']);
    assert.deepEqual(fallbackArguments, ['dhurandhar', ['queued-song']]);
  } finally {
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    delete require.cache[routePath];
    for (const [module, name, original] of originals) {
      module[name] = original;
    }
    if (originalOfficialChannelIds === undefined) {
      delete process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS;
    } else {
      process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS = originalOfficialChannelIds;
    }
  }
});

test('exact song searches return one full-length track across duplicate uploads', async () => {
  const modules = [
    [authUtils, 'optionalAuth', (_req, _res, next) => next()],
    [aiUtils, 'getAISearchPlan', async () => ({
      intent: 'track',
      databaseSearchTerms: [],
      genres: ['Bollywood'],
      songs: [],
    })],
    [songUtils, 'upsertYouTubeSong', async (song) => ({
      toObject: () => ({ ...song }),
    })],
    [searchUtils, 'searchSongsInDb', async () => []],
    [searchUtils, 'searchSongsForTerms', async () => []],
    [youtubeUtils, 'searchYouTubeForQuery', async () => [
      {
        title: 'Dilruba Dilnasheen (Full Video Song) | Saregama Music',
        artist: 'Saregama Music',
        videoId: 'full-song',
        genre: [],
        youtubeMetadata: {
          channelTitle: 'Saregama Music',
          durationSeconds: 240,
        },
      },
      {
        title: 'Dilruba Dilnasheen #Shorts',
        artist: 'Tips Music',
        videoId: 'short-version',
        youtubeMetadata: {
          channelTitle: 'Tips Music',
          durationSeconds: 30,
        },
      },
      {
        title: 'Dilruba Dilnasheen - Official Music Video | Tips Music',
        artist: 'Tips Music',
        videoId: 'duplicate-upload',
        youtubeMetadata: {
          channelTitle: 'Tips Music',
          durationSeconds: 245,
        },
      },
    ]],
    [userUtils, 'loadFavoriteSongIds', (_req, res, next) => {
      res.locals.favoriteSongIds = [];
      next();
    }],
  ];
  const originals = modules.map(([module, name]) => [module, name, module[name]]);
  const routePath = require.resolve('../api/search/search');
  let server;

  for (const [module, name, replacement] of modules) {
    module[name] = replacement;
  }
  delete require.cache[routePath];

  try {
    const app = express();
    app.use('/api/search', require('../api/search/search'));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });

    const url = new URL(`http://127.0.0.1:${server.address().port}/api/search`);
    url.searchParams.set('q', 'Dilruba Dilnasheen');
    const response = await fetch(url);
    const songs = await response.json();

    assert.equal(response.status, 200);
    assert.equal(songs.length, 1);
    assert.equal(songs[0].videoId, 'full-song');
    assert.deepEqual(songs[0].genre, ['Bollywood']);
  } finally {
    if (server?.listening) {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    delete require.cache[routePath];
    for (const [module, name, original] of originals) {
      module[name] = original;
    }
  }
});
