const { runSongAggregationInDb } = require('../helpers/songHelpers');
const { SHUFFLE_SCORE_THRESHOLD } = require('../config/constants');
const { rankSongsGlobally } = require('./songUtils');

/**
* Search indexed song fields with fuzzy matching for every query word.
*
* @param {string} searchTerm - User input for searching
* @param {Array<string>} excludeIds - List of videoIds to exclude
* @returns {Promise<Array>} - Sorted, filtered list of matching songs
*/
async function searchSongsInDb(searchTerm, excludeIds = []) {
  const query = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  if (!query) return [];

  const searchFields = ['title', 'artist', 'composer', 'album'];
  const termWords = query.toLowerCase().split(/\s+/);
  const pipeline = [
    {
      $search: {
        index: 'default',
        compound: {
          should: searchFields.map((field) => ({
            compound: {
              must: termWords.map((word) => ({
                text: {
                  query: word,
                  path: field,
                  fuzzy: { maxEdits: 1, prefixLength: 2 },
                  score: { boost: { value: 10 } },
                },
              })),
            },
          })),
          minimumShouldMatch: 1,
        },
      },
    },
    { $match: { videoId: { $nin: excludeIds } } },
    { $addFields: { score: { $meta: 'searchScore' } } },
    { $match: { score: { $gte: 0.5 } } },
    { $sort: { score: -1, playCount: 1 } },
  ];

  return runSongAggregationInDb(pipeline);
}

/**
* Searches songs and shuffles results if all scores are above a threshold.
*
* @param {string} searchQuery - The search string.
* @param {string[]} excludeIds - List of video IDs to exclude.
* @param {number} threshold - Minimum score to trigger shuffle.
* @returns {Promise<Array>} - The processed song list.
*/
const searchSongsWithPostProcessing = async (searchQuery, excludeIds = [], threshold = SHUFFLE_SCORE_THRESHOLD) => {
  let songs = await searchSongsInDb(searchQuery, excludeIds);
  
  if (!Array.isArray(songs) || songs.length === 0) return [];
  
  const allAboveThreshold = songs.every(song => song?.score >= threshold);
  
  if (allAboveThreshold) {
    const ranked = rankSongsGlobally(songs, songs.length);
    songs = ranked.songs;
  }
  
  return songs;
}

module.exports = { searchSongsInDb, searchSongsWithPostProcessing };
