/**
* Ensure the channel’s genres/langs are arrays.
*/
const normalizeBaseFields = (channel) => {
  // Defensive: handle null/undefined or empty strings gracefully
  const baseGenres = Array.isArray(channel.genre)
    ? channel.genre
    : channel.genre ? [channel.genre] : [];
  const baseLangs = Array.isArray(channel.language)
    ? channel.language
    : channel.language ? [channel.language] : [];
  
  return { baseGenres, baseLangs };
};

module.exports = {
  normalizeBaseFields
};
