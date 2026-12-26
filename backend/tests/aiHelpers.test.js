const assert = require('node:assert/strict');
const test = require('node:test');
const googleGenAI = require('@google/genai');
const { getAISearchPlanGemini } = require('../helpers/aiHelpers');

test('Gemini receives the semantic search prompt and returns a search plan', async () => {
  const originalGoogleGenAI = googleGenAI.GoogleGenAI;
  const originalApiKey = process.env.GOOGLE_GENAI_API_KEY;
  const searchPrompt = 'Interpret Atif search and return search terms plus songs';
  let request;

  process.env.GOOGLE_GENAI_API_KEY = 'test-google-api-key';
  googleGenAI.GoogleGenAI = class {
    constructor({ apiKey }) {
      assert.equal(apiKey, 'test-google-api-key');
      this.models = {
        generateContent: async (options) => {
          request = options;
          return {
            text: JSON.stringify({
              intent: 'artist',
              databaseSearchTerms: ['Atif Aslam'],
              genres: ['Bollywood', 'Pop', ''],
              songs: [{ title: 'Tera Hone Laga Hoon', artist: 'Atif Aslam' }],
            }),
          };
        },
      };
    }
  };

  try {
    const plan = await getAISearchPlanGemini(searchPrompt, 'search test');
    assert.equal(request.contents, searchPrompt);
    assert.equal(request.config.responseMimeType, 'application/json');
    assert.deepEqual(plan.databaseSearchTerms, ['Atif Aslam']);
    assert.equal(plan.intent, 'artist');
    assert.deepEqual(plan.genres, ['Bollywood', 'Pop']);
    assert.equal(plan.songs.length, 1);
  } finally {
    googleGenAI.GoogleGenAI = originalGoogleGenAI;
    if (originalApiKey === undefined) {
      delete process.env.GOOGLE_GENAI_API_KEY;
    } else {
      process.env.GOOGLE_GENAI_API_KEY = originalApiKey;
    }
  }
});
