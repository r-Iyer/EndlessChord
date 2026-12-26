const normalizeSongPart = (value) => String(value || '')
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim();

export const getSongTrackKey = (song) => {
  const title = normalizeSongPart(song?.title);
  const artist = normalizeSongPart(song?.artist);
  return title && artist ? `${artist}|${title}` : '';
};

export const filterUniqueSongs = (
  songs,
  {
    excludeIds = [],
    knownSongs = [],
    seenVideoIds = [],
    seenTrackKeys = [],
  } = {}
) => {
  const videoIds = new Set([
    ...excludeIds,
    ...seenVideoIds,
    ...knownSongs.map((song) => song?.videoId).filter(Boolean),
  ]);
  const trackKeys = new Set([
    ...seenTrackKeys,
    ...knownSongs.map(getSongTrackKey).filter(Boolean),
  ]);
  const uniqueSongs = [];

  for (const song of Array.isArray(songs) ? songs : []) {
    if (!song?.videoId || videoIds.has(song.videoId)) continue;
    const trackKey = getSongTrackKey(song);
    if (trackKey && trackKeys.has(trackKey)) continue;

    videoIds.add(song.videoId);
    if (trackKey) trackKeys.add(trackKey);
    uniqueSongs.push(song);
  }

  return uniqueSongs;
};

export const getRelatedSearchQuery = (songs, originalQuery) => {
  const genreParts = (Array.isArray(songs) ? songs : [])
    .flatMap((song) => Array.isArray(song?.genre) ? song.genre : [song?.genre])
    .filter(Boolean)
    .flatMap((genre) => String(genre).split(/[,;&/|]+/))
    .map((genre) => genre.trim())
    .filter((genre) => {
      const normalized = normalizeSongPart(genre);
      return normalized && !['music', 'song', 'songs', 'soundtrack', 'unknown', 'other'].includes(normalized);
    });
  const genres = [...new Set(genreParts)].slice(0, 2);
  const query = String(originalQuery || '').trim();
  if (!query) return '';

  const relatedQuery = genres.length
    ? `${genres.join(' ')} songs`
    : `similar songs to ${query}`;
  const comparable = (value) => normalizeSongPart(value)
    .replace(/\b(?:song|songs|music|tracks?)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return comparable(relatedQuery) === comparable(query)
    ? `similar songs to ${query}`
    : relatedQuery;
};
