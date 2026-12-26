import { useCallback, useRef, useEffect } from 'react';
import { cancelSearch } from '../services/searchService';

/**
 * Handles channel selection, request cancellation, and URL synchronization.
 * @param {Object} options - Channel data, fetchers, and playback state setters.
 */
export default function useChannelHandlers({
  setUserInteracted,
  setBackendError,
  setIsPlaying,
  setCurrentSong,
  setNextSong,
  setQueue,
  setHistory,
  setIsLoading,
  setIsFetchingSongs,
  setCurrentSelection,
  fetchChannelById,
  fetchSongsForChannel,
  channels,
}) {
  const callIdRef = useRef(0);
  const abortControllerRef = useRef(null);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const setChannelNameInURL = useCallback((channelName) => {
    const params = new URLSearchParams(window.location.search);

    if (channelName) {
      params.set('channel', channelName);
    } else {
      params.delete('channel');
    }

    const queryString = params.toString();
    const newUrl = queryString
      ? `${window.location.pathname}?${queryString}`
      : window.location.pathname;
    window.history.replaceState({}, '', newUrl);
  }, []);

  const selectChannel = useCallback(
    async (channelIdOrName) => {
      // Cancel any previous requests
      cancelSearch();
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      // Create new abort controller for this request
      const abortController = new AbortController();
      abortControllerRef.current = abortController;
      const signal = abortController.signal;

      callIdRef.current += 1;
      const callId = callIdRef.current;
      const isStale = () => callId !== callIdRef.current || signal.aborted;

      // Reset playback and state
      setUserInteracted(true);
      setBackendError(false);
      setIsPlaying(false);
      setCurrentSong(null);
      setNextSong(null);
      setQueue([]);
      setHistory([]); // Clear play history when switching channels
      setIsLoading(true);
      setIsFetchingSongs(true);

      try {
        let channelData = null;
        const isObjectId = /^[0-9a-fA-F]{24}$/.test(channelIdOrName);
        const slugify = (name) => name.replace(/\s+/g, '-').toLowerCase();

        // Resolving from loaded channels
        if (channels.length > 0) {
          channelData = channels.find((c) =>
            isObjectId
              ? c._id === channelIdOrName
              : slugify(c.name) === slugify(channelIdOrName)
          );
        }

        // Only fetch from API if channels are not loaded or not found
        if (!channelData && channels.length === 0) {
          try {
            channelData = await fetchChannelById(channelIdOrName, { signal });
          } catch (error) {
            if (error.name !== 'AbortError' && error.name !== 'CanceledError') {
              throw error;
            }
            return; // Exit silently on abort
          }
        }

        if (isStale()) return;

        // Validate channel
        if (!channelData?._id) {
          throw new Error(`Channel "${channelIdOrName}" not found`);
        }

        // Update channel in selection and URL
        setCurrentSelection(prev => ({ type: 'channel', channel: channelData, album: null }));
        setChannelNameInURL(slugify(channelData.name));

        // Fetch songs with cancellation support
        let songs = [];
        try {
          songs = await fetchSongsForChannel(channelData._id, { signal });
        } catch (error) {
          if (error.name !== 'AbortError' && error.name !== 'CanceledError') {
            throw error;
          }
          return; // Exit silently on abort
        }

        if (isStale()) return;

        // Update state with new songs
        if (Array.isArray(songs) && songs.length > 0) {
          setCurrentSong(songs[0]);
          setNextSong(songs[1] || null);
          setQueue(songs.slice(2));
          setIsPlaying(false);
        } else {
          setIsPlaying(false);
        }
      } catch (error) {
        if (!isStale()) {
          console.error('Channel selection error:', error);
          setBackendError(true);
          setIsPlaying(false);
        }
      } finally {
        if (!isStale()) {
          setIsFetchingSongs(false);
          setIsLoading(false);
        }
      }
    },
    [setUserInteracted, setBackendError, setIsPlaying, setCurrentSong, setNextSong, setQueue, setHistory, setIsLoading, setIsFetchingSongs, setCurrentSelection, fetchChannelById, fetchSongsForChannel, channels, setChannelNameInURL]
  );

  return {
    setChannelNameInURL,
    selectChannel,
  };
}
