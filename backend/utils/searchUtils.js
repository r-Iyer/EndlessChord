const { runSongAggregationInDb } = require('../helpers/songHelpers');
const { INITIAL_SONG_COUNT, NEW_SONG_RATIO } = require('../config/constants');
const { filterDuplicateSongs, getTrackKey } = require('./songUtils');

const SEARCH_FIELDS = ['title', 'artist', 'composer', 'album'];

function normalizeSearchQuery(searchTerm) {
  if (typeof searchTerm !== 'string') return '';

  const normalized = normalizeSearchText(searchTerm);
  let query = normalized
    .replace(/^(?:please\s+)?(?:get|find|play|show|search|recommend|suggest|give)(?:\s+me)?\s+/, '')
    .replace(/^(?:all|some|new)\s+/, '')
    .replace(/^(?:the\s+)?(?:songs?|music|tracks?)\s+(?:from|by|in|of)\s+(?:(?:the\s+)?(?:movie|film)\s+)?/, '')
    .replace(/^(?:the\s+)?(?:movie|film|soundtrack|album)\s+/, '')
    .trim();
  const terms = query.split(/\s+/).filter(Boolean);

  if (terms.length > 1 && /^(?:songs?|music|tracks?)$/.test(terms[terms.length - 1])) {
    terms.pop();
  }
  if (terms.length > 1 && /^(?:movie|film|soundtrack)$/.test(terms[terms.length - 1])) {
    terms.pop();
  }

  query = terms.join(' ');
  return query || normalized;
}

function normalizeSearchText(value) {
  if (typeof value !== 'string') return '';

  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

async function searchSongsInDb(searchTerm, excludeIds = []) {
  const query = normalizeSearchQuery(searchTerm);
  if (!query) return [];

  const terms = query.split(/\s+/);
  const fuzzyTermSearch = {
    compound: {
      must: terms.map((term) => ({
        text: {
          query: term,
          path: SEARCH_FIELDS,
          ...(term.length >= 4
            ? { fuzzy: { maxEdits: 1, prefixLength: 1 } }
            : {}),
          score: { boost: { value: 1 } },
        },
      })),
    },
  };
  const pipeline = [
    {
      $search: {
        index: 'default',
        compound: {
          should: [
            {
              phrase: {
                query,
                path: SEARCH_FIELDS,
                score: { boost: { value: 20 } },
              },
            },
            {
              text: {
                query,
                path: SEARCH_FIELDS,
                matchCriteria: 'all',
                score: { boost: { value: 10 } },
              },
            },
            fuzzyTermSearch,
          ],
          minimumShouldMatch: 1,
        },
      },
    },
    { $match: { videoId: { $nin: excludeIds } } },
    { $addFields: { score: { $meta: 'searchScore' } } },
    { $sort: { score: -1, playCount: 1 } },
    { $limit: 100 },
  ];

  const matches = await runSongAggregationInDb(pipeline);
  return matches.filter((song) => isRelevantDatabaseSong(query, song));
}

async function searchSongsForTerms(searchTerms, excludeIds = []) {
  const queries = [...new Set((searchTerms || [])
    .map(normalizeSearchQuery)
    .filter(Boolean))];
  const resultSets = await Promise.all(
    queries.map((query) => searchSongsInDb(query, excludeIds))
  );
  return mergeDatabaseSearchResults(resultSets);
}

function mergeDatabaseSearchResults(resultSets) {
  const seenVideoIds = new Set();
  const trackKeys = new Set();
  const mergedSongs = [];
  const candidates = resultSets.flat().sort(
    (left, right) => (Number(right.score) || 0) - (Number(left.score) || 0)
  );

  for (const song of candidates) {
    const trackKey = getTrackKey(song);
    const videoId = song?.videoId;

    if (
      (videoId && seenVideoIds.has(videoId))
      || (trackKey && trackKeys.has(trackKey))
    ) {
      continue;
    }

    if (!videoId && !trackKey) continue;
    mergedSongs.push(song);
    if (videoId) seenVideoIds.add(videoId);
    if (trackKey) trackKeys.add(trackKey);
  }

  return mergedSongs.slice(0, 100);
}

function isRelevantDatabaseSong(searchQuery, song) {
  const searchTerms = normalizeSearchQuery(searchQuery).split(/\s+/).filter(Boolean);
  const songTerms = SEARCH_FIELDS
    .flatMap((field) => {
      const value = song?.[field];
      return Array.isArray(value) ? value : [value];
    })
    .flatMap((value) => normalizeSearchText(value).split(/\s+/))
    .filter(Boolean);

  return searchTerms.every((searchTerm) => songTerms.some((songTerm) => (
    songTerm === searchTerm
    || (searchTerm.length >= 4
      && isOneEditApart(searchTerm, songTerm))
  )));
}

function isOneEditApart(first, second) {
  if (Math.abs(first.length - second.length) > 1) return false;

  let firstIndex = 0;
  let secondIndex = 0;
  let edits = 0;

  while (firstIndex < first.length && secondIndex < second.length) {
    if (first[firstIndex] === second[secondIndex]) {
      firstIndex += 1;
      secondIndex += 1;
      continue;
    }

    edits += 1;
    if (edits > 1) return false;
    if (first.length > second.length) firstIndex += 1;
    else if (second.length > first.length) secondIndex += 1;
    else {
      firstIndex += 1;
      secondIndex += 1;
    }
  }

  return edits + (first.length - firstIndex) + (second.length - secondIndex) <= 1;
}

function getSearchAISongCount(
  databaseSongCount,
  limit = INITIAL_SONG_COUNT,
  newSongRatio = NEW_SONG_RATIO
) {
  const newSongQuota = Math.ceil(limit * newSongRatio);
  const databaseQuota = limit - newSongQuota;
  return Math.max(0, limit - Math.min(databaseSongCount, databaseQuota));
}

function blendSearchResults(
  databaseSongs,
  aiSongs,
  limit = INITIAL_SONG_COUNT,
  newSongRatio = NEW_SONG_RATIO
) {
  const newSongQuota = Math.ceil(limit * newSongRatio);
  const databaseQuota = limit - newSongQuota;
  const selectedDatabaseSongs = databaseSongs.slice(0, databaseQuota);
  const aiSongQuota = getSearchAISongCount(databaseSongs.length, limit, newSongRatio);
  const selectedAISongs = filterDuplicateSongs(aiSongs, [], databaseSongs)
    .slice(0, aiSongQuota);
  const remainingSlots = Math.max(
    0,
    limit - selectedDatabaseSongs.length - selectedAISongs.length
  );
  const databaseFallbackSongs = filterDuplicateSongs(
    databaseSongs.slice(selectedDatabaseSongs.length),
    [],
    [...selectedDatabaseSongs, ...selectedAISongs]
  ).slice(0, remainingSlots);

  return [...selectedDatabaseSongs, ...selectedAISongs, ...databaseFallbackSongs];
}

module.exports = {
  normalizeSearchQuery,
  isRelevantDatabaseSong,
  searchSongsInDb,
  searchSongsForTerms,
  mergeDatabaseSearchResults,
  getSearchAISongCount,
  blendSearchResults,
};
