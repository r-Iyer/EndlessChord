const assert = require('assert');
const { filterAISuggestions } = require('../utils/aiUtils');
const { findBestYouTubeMatch } = require('../utils/youtubeUtils');

const baseSongs = [
  { title: 'Déjà Vu', artist: 'Beyoncé', videoId: 'already-played' },
];
const candidates = [
  { title: 'Deja-Vu', artist: 'Beyonce', videoId: 'different-video-id' },
  { title: 'Halo', artist: 'Beyonce', videoId: 'halo-video-id' },
  { title: 'Halo!', artist: 'Beyonce', videoId: 'halo-video-id' },
  { title: 'Different Title', artist: 'Different Artist', videoId: 'already-played' },
  { title: 'New Song', artist: 'New Artist', videoId: 'excluded-video-id' },
  { title: '', artist: 'Unknown', videoId: 'invalid-video-id' },
];

assert.deepStrictEqual(
  filterAISuggestions(candidates, ['excluded-video-id'], baseSongs)
    .map(({ title }) => title),
  ['Halo']
);

const matchedVideo = findBestYouTubeMatch(
  { title: 'Dil Gira Dafatan', artist: 'Ash King, Chinmayi Sripaada' },
  [
    {
      id: { videoId: 'wrong-video' },
      snippet: { title: 'Dil Dhadakne Do', channelTitle: 'T-Series' },
    },
    {
      id: { videoId: 'right-video' },
      snippet: {
        title: 'Dil Gira Dafatan Lyrical | Delhi 6 | Ash King, Chinmayi Sripaada',
        channelTitle: 'T-Series',
      },
    },
  ]
);
assert.strictEqual(matchedVideo.id.videoId, 'right-video');
assert.strictEqual(
  findBestYouTubeMatch(
    { title: 'Dil Gira Dafatan', artist: 'Ash King, Chinmayi Sripaada' },
    [{
      id: { videoId: 'unrelated-video' },
      snippet: { title: 'Dil Dhadakne Do', channelTitle: 'Unrelated Artist' },
    }]
  ),
  null
);

console.log('AI suggestion duplicate filtering passed.');
