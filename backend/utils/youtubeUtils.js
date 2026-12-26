const axios = require('axios');
const stringSimilarity = require('string-similarity');
const logger = require('./loggerUtils');

// YouTube Video Processing Part
async function getYouTubeVideoDetails(songs) {
  try {
    const songsWithVideoInfo = await Promise.all(
      songs.map(async (song) => {
        try {
          const searchQuery = `${song.title} ${song.artist} official music video`;
          const searchResults = await searchYouTube(searchQuery);
          const bestMatch = findBestYouTubeMatch(song, searchResults);
          if (bestMatch) {
            return {
              videoURL: `https://www.youtube.com/watch?v=${bestMatch.id.videoId}`,
              videoId: bestMatch.id.videoId,
              title: song.title,
              artist: song.artist,
              composer: song.composer,
              album: song.album || "Unknown",
              year: song.year,
              genre: song.genre,
              language: song.language
            };
          }
          return null;
        } catch (error) {
          logger.error(`Error searching YouTube for ${song.title}:`, error);
          return null;
        }
      })
    );
    return songsWithVideoInfo.filter(song => song !== null);
  } catch (error) {
    logger.error('Error processing YouTube videos:', error);
    return [];
  }
}

async function searchYouTube(query) {
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    const response = await axios.get(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/96.0.4664.110 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      }
    });
    const html = response.data;
    const initialDataRegex = /var ytInitialData = ({.*?});/;
    const match = html.match(initialDataRegex);
    if (match && match[1]) {
      try {
        const initialData = JSON.parse(match[1]);
        const contents = initialData?.contents?.twoColumnSearchResultsRenderer
          ?.primaryContents?.sectionListRenderer?.contents?.[0]
          ?.itemSectionRenderer?.contents;
        if (contents && Array.isArray(contents)) {
          const results = [];
          for (const item of contents) {
            if (item.videoRenderer) {
              const { videoId, title, ownerText, shortBylineText } = item.videoRenderer;
              if (videoId) {
                const titleText = title?.runs?.map((run) => run.text).join('') || title?.simpleText || '';
                const channelText = ownerText?.runs?.map((run) => run.text).join('')
                  || shortBylineText?.runs?.map((run) => run.text).join('')
                  || '';
                results.push({
                  id: { videoId },
                  snippet: {
                    title: titleText,
                    channelTitle: channelText,
                    thumbnails: {
                      default: { url: `https://i.ytimg.com/vi/${videoId}/default.jpg` }
                    }
                  }
                });
                if (results.length === 10) break;
              }
            }
          }
          if (results.length > 0) return results;
        }
      } catch (e) {
        logger.error('Failed to parse YouTube initial data:', e);
      }
    }
    const fallbackResult = extractTopResultFromHTML(html);
    return fallbackResult ? [fallbackResult] : [];
  } catch (error) {
    logger.error('YouTube alternative search error:', error);
    return null;
  }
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

async function extractTopResultFromHTML(html) {
  try {
    const videoLinkRegex = /href="(\/watch\?v=[^"&]+)"[^>]*>/i;
    const match = videoLinkRegex.exec(html);
    if (match) {
      const href = match[1] || '';
      if (href.includes('/watch?v=')) {
        const videoId = href.split('v=')[1]?.split('&')[0];
        if (videoId) {
          return {
            id: { videoId },
            snippet: {
              title: '',
              thumbnails: {
                default: { url: `https://i.ytimg.com/vi/${videoId}/default.jpg` }
              }
            }
          };
        }
      }
    }
    return null;
  } catch (error) {
    logger.error('HTML extraction error:', error);
    return null;
  }
}

module.exports = {
  getYouTubeVideoDetails,
  findBestYouTubeMatch
};
