const axios = require('axios');
const stringSimilarity = require('string-similarity');
const logger = require('./loggerUtils');

const YOUTUBE_API_BASE_URL = 'https://www.googleapis.com/youtube/v3';
const SEARCH_RESULT_COUNT = 5;
const SEARCH_CONCURRENCY = 5;
const VIDEO_DETAILS_BATCH_SIZE = 50;
const YOUTUBE_MAX_SEARCH_RESULTS = 50;

async function getYouTubeVideoDetails(songs) {
  if (!Array.isArray(songs) || songs.length === 0) return [];

  const apiKey = requireYouTubeApiKey();

  const searches = [];
  for (let index = 0; index < songs.length; index += SEARCH_CONCURRENCY) {
    const batch = songs.slice(index, index + SEARCH_CONCURRENCY);
    const results = await Promise.all(batch.map(async (song) => ({
      song,
      searchResults: await searchYouTube(
        `${song.title} ${song.artist || ''} official music video`.trim(),
        apiKey
      ),
    })));
    searches.push(...results);
  }

  const videoIds = [...new Set(
    searches.flatMap(({ searchResults }) =>
      searchResults.map((result) => result.id?.videoId).filter(Boolean)
    )
  )];
  const videos = await getVideoDetails(videoIds, apiKey);
  const videosById = new Map(videos.map((video) => [video.id, video]));

  return searches
    .map(({ song, searchResults }) => {
      const embeddableResults = searchResults.filter((result) => {
        const video = videosById.get(result.id?.videoId);
        return isPublicEmbeddableVideo(video);
      });
      const match = findBestYouTubeMatch(song, embeddableResults);
      if (!match) return null;

      return mapYouTubeVideoToSong(song, videosById.get(match.id.videoId));
    })
    .filter(Boolean);
}

async function searchYouTubeForQuery(
  query,
  excludeVideoIds = [],
  maxResults = YOUTUBE_MAX_SEARCH_RESULTS
) {
  const normalizedQuery = typeof query === 'string' ? query.trim() : '';
  if (!normalizedQuery) return [];

  const resultLimit = Number.isInteger(maxResults)
    ? Math.max(1, Math.min(maxResults, YOUTUBE_MAX_SEARCH_RESULTS))
    : YOUTUBE_MAX_SEARCH_RESULTS;
  const excludedIds = new Set(excludeVideoIds);
  const apiKey = requireYouTubeApiKey();
  const searchResults = await searchYouTube(normalizedQuery, apiKey, resultLimit);
  const videoIds = [...new Set(
    searchResults
      .map((result) => result.id?.videoId)
      .filter((videoId) => videoId && !excludedIds.has(videoId))
  )];
  const videos = await getVideoDetails(videoIds, apiKey);

  return videos
    .filter(isPublicEmbeddableVideo)
    .map((video) => mapYouTubeVideoToSong({
      title: video.snippet?.title || '',
      artist: video.snippet?.channelTitle || '',
      language: video.snippet?.defaultAudioLanguage
        || video.snippet?.defaultLanguage
        || '',
    }, video));
}

async function searchYouTube(query, apiKey, maxResults = SEARCH_RESULT_COUNT) {
  const data = await requestYouTubeApi('search', {
    part: 'snippet',
    type: 'video',
    maxResults,
    videoCategoryId: '10',
    q: query,
  }, apiKey);

  return Array.isArray(data.items) ? data.items : [];
}

function requireYouTubeApiKey() {
  const apiKey = process.env.YOUTUBE_API_KEY || process.env.GOOGLE_GENAI_API_KEY;
  if (apiKey) return apiKey;

  const error = new Error('YouTube API key is not configured. Set YOUTUBE_API_KEY.');
  error.statusCode = 500;
  throw error;
}

function isPublicEmbeddableVideo(video) {
  return video?.status?.privacyStatus === 'public'
    && video.status.embeddable === true;
}

async function getVideoDetails(videoIds, apiKey) {
  if (videoIds.length === 0) return [];

  const batches = [];
  for (let index = 0; index < videoIds.length; index += VIDEO_DETAILS_BATCH_SIZE) {
    batches.push(videoIds.slice(index, index + VIDEO_DETAILS_BATCH_SIZE));
  }

  const results = await Promise.all(batches.map((batch) =>
    requestYouTubeApi('videos', {
      part: 'snippet,status',
      id: batch.join(','),
    }, apiKey)
  ));

  return results.flatMap((result) => Array.isArray(result.items) ? result.items : []);
}

async function requestYouTubeApi(resource, params, apiKey) {
  try {
    const { data } = await axios.get(`${YOUTUBE_API_BASE_URL}/${resource}`, {
      params: { ...params, key: apiKey },
    });
    return data;
  } catch (cause) {
    const providerError = cause.response?.data?.error;
    const providerMessage = providerError?.message
      || 'No provider error message was returned';
    const providerReasons = [
      ...(Array.isArray(providerError?.errors)
        ? providerError.errors.map((item) => item.reason)
        : []),
      ...(Array.isArray(providerError?.details)
        ? providerError.details.map((item) => item.reason)
        : []),
    ].filter(Boolean);
    const providerCode = [
      providerError?.code || cause.response?.status,
      providerError?.status,
      ...new Set(providerReasons),
    ].filter(Boolean).join('/');
    logger.error(
      `[YouTube API] ${resource} request failed${providerCode ? ` (${providerCode})` : ''}: ${providerMessage}`
    );
    const error = new Error(
      `YouTube Data API request failed${providerCode ? ` (${providerCode})` : ''}: ${providerMessage}`
    );
    error.statusCode = 502;
    throw error;
  }
}

function mapYouTubeVideoToSong(candidate, video) {
  const snippet = video.snippet || {};
  const thumbnails = snippet.thumbnails || {};
  const thumbnail = thumbnails.maxres
    || thumbnails.standard
    || thumbnails.high
    || thumbnails.medium
    || thumbnails.default;

  return {
    videoId: video.id,
    videoURL: `https://www.youtube.com/watch?v=${video.id}`,
    title: snippet.title || candidate.title,
    artist: candidate.artist || snippet.channelTitle || '',
    composer: candidate.composer || '',
    album: candidate.album || '',
    year: candidate.year || '',
    genre: candidate.genre || [],
    language: snippet.defaultAudioLanguage
      || snippet.defaultLanguage
      || candidate.language
      || '',
    youtubeMetadata: {
      channelId: snippet.channelId || '',
      channelTitle: snippet.channelTitle || '',
      description: snippet.description || '',
      publishedAt: snippet.publishedAt || null,
      categoryId: snippet.categoryId || '',
      tags: Array.isArray(snippet.tags) ? snippet.tags : [],
      thumbnailUrl: thumbnail?.url || '',
      defaultLanguage: snippet.defaultLanguage || '',
      defaultAudioLanguage: snippet.defaultAudioLanguage || '',
    },
  };
}

const normalizeMatchText = (value) => String(value || '')
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

const includesPhrase = (text, phrase) => ` ${text} `.includes(` ${phrase} `);

const findBestYouTubeMatch = (song, searchResults) => {
  const targetTitle = normalizeMatchText(song.title);
  const targetArtist = normalizeMatchText(song.artist);
  if (!targetTitle || !targetArtist || !Array.isArray(searchResults)) return null;

  const scored = searchResults.map((result) => {
    const resultTitle = normalizeMatchText(result.snippet?.title);
    const resultChannel = normalizeMatchText(result.snippet?.channelTitle);
    if (!result.id?.videoId || !resultTitle) return { result, score: 0 };

    const titleScore = includesPhrase(resultTitle, targetTitle)
      ? 1
      : stringSimilarity.compareTwoStrings(targetTitle, resultTitle);
    const artistText = `${resultTitle} ${resultChannel}`;
    const artistScore = includesPhrase(artistText, targetArtist)
      ? 1
      : Math.max(
        stringSimilarity.compareTwoStrings(targetArtist, resultTitle),
        stringSimilarity.compareTwoStrings(targetArtist, resultChannel)
      );

    return { result, score: titleScore * 0.7 + artistScore * 0.3 };
  });

  scored.sort((left, right) => right.score - left.score);
  return scored[0]?.score >= 0.58 ? scored[0].result : null;
};

module.exports = {
  getYouTubeVideoDetails,
  searchYouTubeForQuery,
  findBestYouTubeMatch,
  mapYouTubeVideoToSong,
};
