// Song-related limits and thresholds
const DEFAULT_SONG_COUNT = 20;
const INITIAL_SONG_COUNT = 10;
const MINIMUM_SONG_COUNT = 5;
const NEW_SONG_RATIO = 0.4;
const RECOMMENDATION_DAYS = {
  RECENT: 1,
  SHORT_TERM: 3,
  MEDIUM_TERM: 7,
};
const RECOMMENDATION_WEIGHTS = {
  COMPLETED: 0.18,
  SKIPPED: 0.12,
  FAVORITE: 0.25,
};
const CACHED_SONG_COUNT_LIMIT = 10;
const CACHED_SONG_COUNT_RETURNED = 4;
const SHUFFLE_SCORE_THRESHOLD = 2.5

// Path constants
const SONG_PATH = "songs";
const INITIAL_LOAD = "initial";

//AI Prompt

const RECOMMENDATION_PROMPT_TEMPLATE = `
Return exactly {{SONG_COUNT}} real, existing music tracks.

Context:
- Language: {{LANGUAGE}}
- Genres: {{GENRES}}
- Channel description: {{DESCRIPTION}}
- Exclude these artist/title pairs: {{EXCLUDED_TRACKS}}

Requirements:
- Do not repeat an excluded track or duplicate artist/title pairs, including differences in punctuation or accents.
- Return one object per distinct track.
- Use official or commonly recognized artist releases.
- Avoid live recordings, mashups, fan uploads, remixes, and covers unless requested.
- Prefer a mix of years and artists.
- Search query context, if provided: {{SEARCH_QUERY}}

Return JSON only, with no markdown or surrounding text:
[
  {
    "title": "Exact track title",
    "artist": "Primary artist",
    "composer": "Composer or empty string",
    "album": "Official album or single title",
    "year": "Four-digit year",
    "genre": ["Genre"],
    "language": "Language"
  }
]
`;

module.exports = {
  DEFAULT_SONG_COUNT,
  INITIAL_SONG_COUNT,
  MINIMUM_SONG_COUNT,
  NEW_SONG_RATIO,
  RECOMMENDATION_DAYS,
  RECOMMENDATION_WEIGHTS,
  CACHED_SONG_COUNT_LIMIT,
  CACHED_SONG_COUNT_RETURNED,
  SONG_PATH,
  INITIAL_LOAD,
  SHUFFLE_SCORE_THRESHOLD,
  RECOMMENDATION_PROMPT_TEMPLATE
};
