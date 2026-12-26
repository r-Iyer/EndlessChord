/**
 * Handles song URL helpers for explicit shared/deep links.
 */
export default function useSongHandlers(currentSong) {
  
  const setSongInURL = (song) => {
    const url = new URL(window.location.href);
    if (song?.videoId) {
      url.searchParams.set('songId', song.videoId);
    } else {
      url.searchParams.delete('songId');
    }
    window.history.replaceState(null, '', url.toString());
  };

  const getSongFromURL = () => {
    const params = new URLSearchParams(window.location.search);
    return params.get('songId');
  };

  return { setSongInURL, getSongFromURL };
}
