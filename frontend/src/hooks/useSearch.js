import { useState, useCallback, useRef } from 'react';
import { cancelFetchSongs } from '../services/songService';
import { cancelSearch, searchService } from '../services/searchService';
import { INITIAL } from '../constants/constants';

/**
 * Owns search state, URL synchronization, cancellation, and playback updates.
 * @param {Object} options - State setters used to reset playback and report errors.
 */
export default function useSearch({
  setUserInteracted,
  setBackendError,
  setIsPlaying,
  setCurrentSong,
  setNextSong,
  setQueue,
  setIsLoading,
  setCurrentSelection,
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchMode, setIsSearchMode] = useState(false);
  const [searchSessionId, setSearchSessionId] = useState(0);

  // Ref to track the latest search call so we can ignore stale results
  const callIdRef = useRef(0);

  const setSearchInURL = useCallback((query) => {
    const params = new URLSearchParams(window.location.search);
    params.delete('songId');

    if (query) {
      params.set('search', query);
      params.delete('channel');
    } else {
      params.delete('search');
    }

    const queryString = params.toString();
    const newUrl = queryString
      ? `${window.location.pathname}?${queryString}`
      : window.location.pathname;

    window.history.replaceState({}, '', newUrl);
  }, []);

  /**
   * Reads the current `?search=` value from the URL (if any).
   */
  const getSearchFromURL = useCallback(() => {
    return new URLSearchParams(window.location.search).get('search');
  }, []);

  /**
   * Initiates a new search:
   * Starts a search and ignores results from any request superseded by a newer action.
   */
  const handleSearch = useCallback(
    async (query) => {
      const trimmed = query.trim();
      if (!trimmed) {
        return;
      }

      // Cancel any in-flight song fetch first
      cancelFetchSongs();

      // Bump callId so that any previous/ongoing search becomes stale
      callIdRef.current += 1;
      const thisCallId = callIdRef.current;

      // Enter “search mode” and update URL
      setUserInteracted(true);
      setBackendError(false);
      setIsPlaying(false);
      setIsLoading(true);
      setSearchSessionId((sessionId) => sessionId + 1);

      setCurrentSelection(null);
      setSearchQuery(trimmed);
      setIsSearchMode(true);
      setSearchInURL(trimmed);

      // Clear any existing playback state
      setCurrentSong(null);
      setNextSong(null);
      setQueue([]);

      try {
        // Fire off the actual search
        const songs = await searchService({
          query: trimmed,
          options: {
            excludeIds: [],
            source: INITIAL,
          },
        });

        // If, in the meantime, another search has started, bail
        if (thisCallId !== callIdRef.current) {
          return;
        }

        // Populate playback state from search results
        if (Array.isArray(songs) && songs.length > 0) {
          setCurrentSong(songs[0]);
          setNextSong(songs[1] || null);
          setQueue(songs.slice(2));
        }
      } catch (error) {
        if (thisCallId !== callIdRef.current) return;
        if (error?.name === 'CanceledError' || error?.name === 'AbortError') {
          return;
        }

        console.error('Search failed:', error);
        setBackendError(true);
      } finally {
        if (thisCallId === callIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [
      setUserInteracted,
      setBackendError,
      setIsPlaying,
      setCurrentSong,
      setNextSong,
      setQueue,
      setIsLoading,
      setCurrentSelection,
      setSearchInURL,
    ]
  );

  /**
   * Exits search mode and invalidates any in-flight search request.
   */
  const clearSearch = useCallback(() => {
    callIdRef.current += 1;
    cancelSearch();
    setSearchQuery('');
    setIsSearchMode(false);
    setSearchInURL('');
    setIsLoading(false);
  }, [setIsLoading, setSearchInURL]);

  return {
    searchQuery,
    searchSessionId,
    isSearchMode,
    handleSearch,
    clearSearch,
    getSearchFromURL,
  };
}
