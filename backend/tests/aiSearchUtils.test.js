const assert = require('node:assert/strict');
const test = require('node:test');
const {
  buildAISearchPrompt,
  getAISearchPlan,
  resolveAISearchSuggestions,
} = require('../utils/aiUtils');
const aiHelpers = require('../helpers/aiHelpers');
const youtubeUtils = require('../utils/youtubeUtils');

test('AI search prompt keeps the original query and excludes database tracks', () => {
  const prompt = buildAISearchPrompt('Get me Atif Songs', 6, [{
    title: 'Tera Hone Laga Hoon',
    artist: 'Atif Aslam',
  }]);

  assert.match(prompt, /"Get me Atif Songs"/);
  assert.match(prompt, /Up to 6 real, distinct song candidates/);
  assert.match(prompt, /concise databaseSearchTerms/);
  assert.match(prompt, /concise genres that describe the query's music/);
  assert.match(prompt, /Use intent "track" only when the query names a specific song/);
  assert.match(prompt, /Do not return an empty songs array/);
  assert.match(prompt, /Atif Aslam - Tera Hone Laga Hoon/);
  assert.match(prompt, /Populate databaseSearchTerms and songs independently/);
  assert.match(prompt, /a bare movie or TV title as a request for its soundtrack/);
});

test('AI search resolves candidates through YouTube and filters known and queued tracks', async () => {
  const originalGeminiRequest = aiHelpers.getAISearchPlanGemini;
  const originalYoutubeLookup = youtubeUtils.getYouTubeVideoDetails;
  const baseSongs = [{
    title: 'Existing Track',
    artist: 'Atif Aslam',
    videoId: 'existing-video',
  }];
  let prompt;
  let youtubeCandidates;

  aiHelpers.getAISearchPlanGemini = async (requestPrompt, requestLabel) => {
    prompt = requestPrompt;
    assert.equal(requestLabel, 'search: Get me Atif Songs');
    return {
    intent: 'artist',
      databaseSearchTerms: ['Atif Aslam'],
      genres: ['Bollywood'],
      songs: [
        { title: 'Existing Track', artist: 'Atif Aslam' },
        { title: 'New Track', artist: 'Atif Aslam' },
        { title: 'Queued Track', artist: 'Atif Aslam' },
      ],
    };
  };
  youtubeUtils.getYouTubeVideoDetails = async (candidates) => {
    youtubeCandidates = candidates;
    return candidates.map((candidate) => ({
      ...candidate,
      videoId: candidate.title === 'Queued Track' ? 'queued-video' : 'new-video',
    }));
  };

  try {
    const plan = await getAISearchPlan(
      'Get me Atif Songs',
      1,
      baseSongs
    );

    assert.match(prompt, /"Get me Atif Songs"/);
    assert.match(prompt, /Up to 3 real, distinct song candidates/);
    assert.deepEqual(plan.databaseSearchTerms, ['Atif Aslam']);
    assert.equal(plan.intent, 'artist');
    assert.deepEqual(plan.genres, ['Bollywood']);
    assert.deepEqual(
      plan.songs.map((candidate) => candidate.title),
      ['Existing Track', 'New Track', 'Queued Track']
    );
    const songs = await resolveAISearchSuggestions(
      plan.songs,
      1,
      ['queued-video'],
      baseSongs
    );
    assert.deepEqual(
      youtubeCandidates.map((candidate) => candidate.title),
      ['New Track', 'Queued Track']
    );
    assert.deepEqual(songs.map((song) => song.videoId), ['new-video']);
  } finally {
    aiHelpers.getAISearchPlanGemini = originalGeminiRequest;
    youtubeUtils.getYouTubeVideoDetails = originalYoutubeLookup;
  }
});
