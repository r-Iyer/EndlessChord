const { GoogleGenAI } = require("@google/genai");
const logger = require('../utils/loggerUtils');

const AI_MODEL = 'gemini-3.5-flash-lite';

/**
 * Fetch and parse AI recommendations with a single Gemini request.
 * @param {string} recommendationPrompt - Prompt to send to AI model
 * @param {string} channelName - Name of the channel (for logging)
 * @returns {Promise<Array>} Parsed recommendations
 */
const getAIRecommendationsGemini = async (recommendationPrompt, channelName) => {
  if (!process.env.GOOGLE_GENAI_API_KEY) {
    const error = new Error('Google Gemini API key is not configured');
    error.statusCode = 500;
    throw error;
  }

  logger.info(`[AI] Fetching suggestions for channel: ${channelName} using ${AI_MODEL}`);
  let response;
  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GOOGLE_GENAI_API_KEY });
    response = await ai.models.generateContent({
      model: AI_MODEL,
      contents: recommendationPrompt,
      config: { responseMimeType: 'application/json' },
    });
  } catch (cause) {
    logger.error(`[AI] Gemini request failed for channel ${channelName}:`, cause?.message || cause);
    const error = new Error('Gemini recommendation request failed');
    error.statusCode = 502;
    throw error;
  }

  try {
    const suggestions = JSON.parse(response.text);
    if (!Array.isArray(suggestions)) {
      throw new Error('Gemini response must be a JSON array');
    }
    logger.info(`[AI] Parsed suggestions: ${suggestions.length} items`);
    return suggestions;
  } catch (cause) {
    logger.error(`[AI] Invalid JSON response for channel ${channelName}:`, cause);
    const error = new Error('Gemini returned an invalid recommendation response');
    error.statusCode = 502;
    throw error;
  }
};

module.exports = {
  getAIRecommendationsGemini
};
