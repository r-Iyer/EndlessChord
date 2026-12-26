const googleGenAI = require('@google/genai');
const logger = require('../utils/loggerUtils');

const AI_MODEL = 'gemini-3.5-flash-lite';
const SEARCH_INTENTS = new Set([
  'track',
  'artist',
  'album',
  'movie_or_tv',
  'genre_or_mood',
  'other',
]);

/**
 * Fetch and parse AI recommendations with a single Gemini request.
 * @param {string} recommendationPrompt - Prompt to send to AI model
 * @param {string} requestLabel - Request context (for logging)
 * @returns {Promise<Array>} Parsed recommendations
 */
const getAIRecommendationsGemini = async (recommendationPrompt, requestLabel) => {
  const suggestions = await getGeminiJson(recommendationPrompt, requestLabel);
  if (!Array.isArray(suggestions)) {
    throw invalidResponseError(requestLabel, 'Gemini response must be a JSON array');
  }

  logger.info(`[AI] Parsed suggestions: ${suggestions.length} items`);
  return suggestions;
};

const getAISearchPlanGemini = async (searchPrompt, requestLabel) => {
  const plan = await getGeminiJson(searchPrompt, requestLabel);
  if (
    !plan
    || typeof plan !== 'object'
    || Array.isArray(plan)
    || !Array.isArray(plan.databaseSearchTerms)
    || !Array.isArray(plan.songs)
  ) {
    throw invalidResponseError(
      requestLabel,
      'Gemini search response must contain databaseSearchTerms and songs arrays'
    );
  }

  const databaseSearchTerms = plan.databaseSearchTerms
    .filter((term) => typeof term === 'string' && term.trim())
    .map((term) => term.trim());
  const genres = Array.isArray(plan.genres)
    ? [...new Set(plan.genres
      .filter((genre) => typeof genre === 'string' && genre.trim())
      .map((genre) => genre.trim()))].slice(0, 3)
    : [];
  const intent = SEARCH_INTENTS.has(plan.intent) ? plan.intent : 'other';
  logger.info(
    `[AI] Parsed search plan: ${intent} intent, ${databaseSearchTerms.length} database terms, ${genres.length} genres, ${plan.songs.length} song candidates`
  );

  return { intent, databaseSearchTerms, genres, songs: plan.songs };
};

async function getGeminiJson(prompt, requestLabel) {
  if (!process.env.GOOGLE_GENAI_API_KEY) {
    const error = new Error('Google API key is not configured');
    error.statusCode = 500;
    throw error;
  }

  logger.info(`[AI] Fetching suggestions for ${requestLabel} using ${AI_MODEL}`);
  let response;
  try {
    const ai = new googleGenAI.GoogleGenAI({ apiKey: process.env.GOOGLE_GENAI_API_KEY });
    response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
  } catch (cause) {
    const errorMessage = cause instanceof Error ? cause.message : String(cause);
    logger.error(`[AI] Gemini request failed for ${requestLabel}: ${errorMessage}`);
    const error = new Error('Gemini recommendation request failed');
    error.statusCode = 502;
    throw error;
  }

  try {
    return JSON.parse(response.text);
  } catch (cause) {
    logger.error(`[AI] Invalid JSON response for ${requestLabel}:`, cause);
    const error = new Error('Gemini returned an invalid recommendation response');
    error.statusCode = 502;
    throw error;
  }
}

function invalidResponseError(requestLabel, message) {
  logger.error(`[AI] Invalid response for ${requestLabel}: ${message}`);
  const error = new Error('Gemini returned an invalid recommendation response');
  error.statusCode = 502;
  return error;
}

module.exports = {
  getAIRecommendationsGemini,
  getAISearchPlanGemini,
};
