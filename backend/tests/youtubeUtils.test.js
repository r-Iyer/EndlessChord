const assert = require('node:assert/strict');
const test = require('node:test');
const axios = require('axios');
const {
  getYouTubeVideoDetails,
  searchYouTubeForQuery,
} = require('../utils/youtubeUtils');

test('resolves AI candidates with embeddable YouTube metadata and AI fallbacks', async () => {
  const originalGet = axios.get;
  const originalApiKey = process.env.YOUTUBE_API_KEY;
  const originalOfficialChannelIds = process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS;
  const requests = [];

  process.env.YOUTUBE_API_KEY = 'test-youtube-api-key';
  process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS = 'youtube-channel-id';
  axios.get = async (url, { params }) => {
    requests.push({ url, params });

    if (url.endsWith('/search')) {
      return {
        data: {
          items: [
            {
              id: { videoId: 'blocked-video' },
              snippet: {
                title: 'Song Name - Artist Name Official Music Video',
                channelTitle: 'Artist Name',
              },
            },
            {
              id: { videoId: 'untrusted-video' },
              snippet: {
                title: 'Song Name - Artist Name Official Music Video',
                channelTitle: 'Fan Uploads',
              },
            },
            {
              id: { videoId: 'playable-video' },
              snippet: {
                title: 'Song Name Official Video',
                channelTitle: 'Artist Name Official',
              },
            },
            {
              id: { videoId: 'short-video' },
              snippet: {
                title: 'Song Name #Shorts',
                channelTitle: 'Artist Name',
              },
            },
          ],
        },
      };
    }

    if (url.endsWith('/videos')) {
      return {
        data: {
          items: [
            {
              id: 'blocked-video',
              status: { privacyStatus: 'public', embeddable: false },
              contentDetails: { duration: 'PT4M' },
            },
            {
              id: 'playable-video',
              status: { privacyStatus: 'public', embeddable: true },
              contentDetails: { duration: 'PT4M' },
              snippet: {
                title: 'Song Name (Official Video)',
                channelId: 'youtube-channel-id',
                channelTitle: 'Official Artist Channel',
                description: 'Official video description',
                publishedAt: '2020-01-02T00:00:00Z',
                categoryId: '10',
                tags: ['song', 'music'],
                thumbnails: {
                  high: { url: 'https://example.test/thumbnail.jpg' },
                },
              },
            },
            {
              id: 'untrusted-video',
              status: { privacyStatus: 'public', embeddable: true },
              contentDetails: { duration: 'PT4M' },
              snippet: {
                title: 'Song Name - Artist Name Official Music Video',
                channelId: 'untrusted-channel-id',
                channelTitle: 'Fan Uploads',
              },
            },
            {
              id: 'short-video',
              status: { privacyStatus: 'public', embeddable: true },
              contentDetails: { duration: 'PT30S' },
              snippet: { title: 'Song Name #Shorts' },
            },
          ],
        },
      };
    }

    throw new Error(`Unexpected YouTube API endpoint: ${url}`);
  };

  try {
    const [song] = await getYouTubeVideoDetails([{
      title: 'Song Name',
      artist: 'Artist Name',
      composer: 'AI Composer',
      album: 'AI Album',
      year: '1990',
      genre: ['Pop'],
      language: 'English',
    }]);

    assert.equal(requests.length, 2);
    assert.equal(requests[0].params.key, 'test-youtube-api-key');
    assert.equal(requests[0].params.type, 'video');
    assert.equal(requests[1].params.part, 'snippet,status,contentDetails,statistics');
    assert.equal(song.videoId, 'playable-video');
    assert.equal(song.title, 'Song Name (Official Video)');
    assert.equal(song.artist, 'Artist Name');
    assert.equal(song.composer, 'AI Composer');
    assert.equal(song.youtubeMetadata.channelTitle, 'Official Artist Channel');
    assert.equal(song.youtubeMetadata.publishedAt, '2020-01-02T00:00:00Z');
    assert.deepEqual(song.youtubeMetadata.tags, ['song', 'music']);
    assert.equal(song.youtubeMetadata.thumbnailUrl, 'https://example.test/thumbnail.jpg');
    assert.equal(song.youtubeMetadata.durationSeconds, 240);
  } finally {
    axios.get = originalGet;
    if (originalApiKey === undefined) {
      delete process.env.YOUTUBE_API_KEY;
    } else {
      process.env.YOUTUBE_API_KEY = originalApiKey;
    }
    if (originalOfficialChannelIds === undefined) {
      delete process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS;
    } else {
      process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS = originalOfficialChannelIds;
    }
  }
});
test('fails clearly when the YouTube Data API key is missing', async () => {
  const originalApiKey = process.env.YOUTUBE_API_KEY;
  const originalGeminiApiKey = process.env.GOOGLE_GENAI_API_KEY;
  delete process.env.YOUTUBE_API_KEY;
  delete process.env.GOOGLE_GENAI_API_KEY;

  try {
    await assert.rejects(
      getYouTubeVideoDetails([{ title: 'Song', artist: 'Artist' }]),
      { message: 'YouTube API key is not configured. Set YOUTUBE_API_KEY.', statusCode: 500 }
    );
  } finally {
    if (originalApiKey !== undefined) {
      process.env.YOUTUBE_API_KEY = originalApiKey;
    }
    if (originalGeminiApiKey !== undefined) {
      process.env.GOOGLE_GENAI_API_KEY = originalGeminiApiKey;
    }
  }
});

test('uses the Gemini key for YouTube when the dedicated key is absent', async () => {
  const originalGet = axios.get;
  const originalApiKey = process.env.YOUTUBE_API_KEY;
  const originalGeminiApiKey = process.env.GOOGLE_GENAI_API_KEY;
  const requests = [];
  delete process.env.YOUTUBE_API_KEY;
  process.env.GOOGLE_GENAI_API_KEY = 'legacy-google-api-key';
  axios.get = async (url, { params }) => {
    requests.push({ url, params });
    return { data: { items: [] } };
  };

  try {
    await searchYouTubeForQuery('Dhurandhar');
    assert.equal(requests.length, 1);
    assert.equal(requests[0].params.key, 'legacy-google-api-key');
  } finally {
    axios.get = originalGet;
    if (originalApiKey === undefined) {
      delete process.env.YOUTUBE_API_KEY;
    } else {
      process.env.YOUTUBE_API_KEY = originalApiKey;
    }
    if (originalGeminiApiKey === undefined) {
      delete process.env.GOOGLE_GENAI_API_KEY;
    } else {
      process.env.GOOGLE_GENAI_API_KEY = originalGeminiApiKey;
    }
  }
});

test('surfaces YouTube API permission reasons without exposing request details', async () => {
  const originalGet = axios.get;
  const originalApiKey = process.env.YOUTUBE_API_KEY;
  process.env.YOUTUBE_API_KEY = 'test-youtube-api-key';
  axios.get = async () => {
    const error = new Error('Request failed');
    error.response = {
      status: 403,
      data: {
        error: {
          code: 403,
          status: 'PERMISSION_DENIED',
          message: 'Permission denied on the service.',
          errors: [{ reason: 'forbidden' }],
        },
      },
    };
    throw error;
  };

  try {
    await assert.rejects(
      searchYouTubeForQuery('Dhurandhar'),
      {
        statusCode: 502,
        message: 'YouTube Data API request failed (403/PERMISSION_DENIED/forbidden): Permission denied on the service.',
      }
    );
  } finally {
    axios.get = originalGet;
    if (originalApiKey === undefined) {
      delete process.env.YOUTUBE_API_KEY;
    } else {
      process.env.YOUTUBE_API_KEY = originalApiKey;
    }
  }
});

test('searches YouTube with a songs suffix and filters for trusted or popular videos', async () => {
  const originalGet = axios.get;
  const originalApiKey = process.env.YOUTUBE_API_KEY;
  const originalOfficialChannelIds = process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS;
  const requests = [];

  process.env.YOUTUBE_API_KEY = 'test-youtube-api-key';
  process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS = 'label-channel-id';
  axios.get = async (url, { params }) => {
    requests.push({ url, params });

    if (url.endsWith('/search')) {
      return {
        data: {
          items: [
            { id: { videoId: 'search-result' } },
            { id: { videoId: 'random-result' } },
            { id: { videoId: 'topic-result' } },
            { id: { videoId: 'popular-result' } },
            { id: { videoId: 'unpopular-result' } },
            { id: { videoId: 'short-result' } },
            { id: { videoId: 'excluded-result' } },
          ],
        },
      };
    }

    if (url.endsWith('/videos')) {
      return {
        data: {
          items: [
            {
              id: 'search-result',
              status: { privacyStatus: 'public', embeddable: true },
              contentDetails: { duration: 'PT3M10S' },
              snippet: {
                title: 'Dhurandhar Song',
                channelId: 'label-channel-id',
                channelTitle: 'Music Label',
                publishedAt: '2025-01-02T00:00:00Z',
                categoryId: '10',
                defaultAudioLanguage: 'hi',
                thumbnails: { high: { url: 'https://example.test/song.jpg' } },
              },
            },
            {
              id: 'random-result',
              status: { privacyStatus: 'public', embeddable: true },
              contentDetails: { duration: 'PT3M' },
              snippet: {
                title: 'Dhurandhar Unofficial Upload',
                channelId: 'random-channel-id',
                channelTitle: 'Random Uploads',
              },
            },
            {
              id: 'topic-result',
              status: { privacyStatus: 'public', embeddable: true },
              contentDetails: { duration: 'PT3M' },
              snippet: {
                title: 'Dhurandhar Song',
                channelId: 'topic-channel-id',
                channelTitle: 'Artist Name - Topic',
              },
            },
            {
              id: 'popular-result',
              status: { privacyStatus: 'public', embeddable: true },
              contentDetails: { duration: 'PT3M' },
              statistics: { viewCount: '1000000' },
              snippet: {
                title: 'Popular Dhurandhar Song',
                channelId: 'popular-channel-id',
                channelTitle: 'Popular Music Uploads',
              },
            },
            {
              id: 'unpopular-result',
              status: { privacyStatus: 'public', embeddable: true },
              contentDetails: { duration: 'PT3M' },
              statistics: { viewCount: '999999' },
              snippet: {
                title: 'Unpopular Dhurandhar Upload',
                channelId: 'unpopular-channel-id',
                channelTitle: 'Random Uploads',
              },
            },
            {
              id: 'short-result',
              status: { privacyStatus: 'public', embeddable: true },
              contentDetails: { duration: 'PT30S' },
              snippet: {
                title: 'Dhurandhar #Shorts',
                channelId: 'label-channel-id',
                channelTitle: 'Music Label',
              },
            },
          ],
        },
      };
    }

    throw new Error(`Unexpected YouTube API endpoint: ${url}`);
  };

  try {
    const songs = await searchYouTubeForQuery(
      'Dhurandhar',
      ['excluded-result']
    );

    assert.equal(requests.length, 2);
    assert.equal(requests[0].params.q, 'Dhurandhar songs');
    assert.equal(requests[0].params.maxResults, 50);
    assert.equal(requests[0].params.videoCategoryId, '10');
    assert.equal(
      requests[1].params.id,
      'search-result,random-result,topic-result,popular-result,unpopular-result,short-result'
    );
    assert.equal(songs.length, 3);
    assert.equal(songs[0].title, 'Dhurandhar Song');
    assert.equal(songs[0].artist, 'Music Label');
    assert.equal(songs[0].videoId, 'search-result');
    assert.equal(songs[0].language, 'hi');
    assert.equal(songs[0].youtubeMetadata.thumbnailUrl, 'https://example.test/song.jpg');
    assert.equal(songs[1].videoId, 'topic-result');
    assert.equal(songs[2].videoId, 'popular-result');
    assert.equal(songs[2].youtubeMetadata.viewCount, 1_000_000);
  } finally {
    axios.get = originalGet;
    if (originalApiKey === undefined) {
      delete process.env.YOUTUBE_API_KEY;
    } else {
      process.env.YOUTUBE_API_KEY = originalApiKey;
    }
    if (originalOfficialChannelIds === undefined) {
      delete process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS;
    } else {
      process.env.YOUTUBE_OFFICIAL_CHANNEL_IDS = originalOfficialChannelIds;
    }
  }
});
