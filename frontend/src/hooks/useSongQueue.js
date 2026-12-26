import { useEffect, useCallback, useRef } from 'react';
import {
  fetchSongsService,
  cancelFetchSongs,
} from '../services/songService';
import { searchService, cancelSearch } from '../services/searchService';
import { INITIAL, REFRESH } from '../constants/constants';
import {
  filterUniqueSongs,
  getRelatedSearchQuery,
  getSongTrackKey,
} from '../utils/songUtils';

/**
* Hook to manage the song queue, including fetching new songs from either
* a channel or a search query, while ensuring no duplicates and respecting
* the current playback history.
* @param {Object} options - Current selection, playback state, setters, and search query.
* @returns {{ fetchSongs: Function, fetchSongsForChannel: Function, fetchMoreSongs: Function }}
*/
export default function useSongQueue({
  currentSelection,
  currentSong,
  setCurrentSong,
  setIsPlaying,
  nextSong,
  setNextSong,
  queue,
  setQueue,
  setIsFetchingSongs,
  setBackendError,
  history,
  searchQuery,
  searchSessionId,
}) {
  // Refs to always grab latest values inside async callbacks
  const nextSongRef = useRef(nextSong);
  const queueRef = useRef(queue);
  const searchQueryRef = useRef(searchQuery);
  const searchSessionIdRef = useRef(searchSessionId);
  const seenSearchVideoIdsRef = useRef(new Set());
  const seenSearchTrackKeysRef = useRef(new Set());
  const relatedSearchQueryRef = useRef('');
  const searchExhaustedRef = useRef(false);
  
  // Ref to prevent overlapping fetchSongs calls
  const ongoingFetchRef = useRef(false);
  
  useEffect(() => {
    nextSongRef.current = nextSong;
    queueRef.current = queue;
    searchQueryRef.current = searchQuery;
    if (searchSessionIdRef.current !== searchSessionId) {
      searchSessionIdRef.current = searchSessionId;
      seenSearchVideoIdsRef.current.clear();
      seenSearchTrackKeysRef.current.clear();
      relatedSearchQueryRef.current = '';
      searchExhaustedRef.current = false;
    }
  }, [nextSong, queue, searchQuery, searchSessionId]);
  
  /**
  * Core function to fetch songs. Depending on whether searchQueryRef.current
  * is nonempty, it calls the searchService or fetchSongsService. It excludes
  * any video IDs already in currentSong, nextSongRef, queueRef, or history.
  *
  * Options:
  * - channelId: string (defaults to currentSelection?.channel?._id)
  * - setAsCurrent: boolean   → if true, update currentSong & nextSong & queue
  * - appendToQueue: boolean  → if true, append results to existing queue
  * - initial: boolean        → if true, indicates initial load (used by fetchSongsService)
  *
  * Returns an array of valid song objects (possibly empty).
  */
  const fetchSongs = useCallback(
    async (options = {}) => {
      const {
        channelId = currentSelection?.channel?._id,
        setAsCurrent = false,
        appendToQueue = false,
        initial = false,
      } = options;
      const fetchSessionId = searchSessionId;
      
      // For non-initial loads: skip if already fetching
      if (!initial && ongoingFetchRef.current) {
        return [];
      }
      
      // For initial load: cancel ongoing fetches before proceeding
      if (initial && ongoingFetchRef.current) {
        cancelFetchSongs();
        cancelSearch();
      }
      
      // If no channel and no search, nothing to fetch
      if (!channelId && !searchQueryRef.current) {
        return [];
      }
      if (searchQueryRef.current && searchExhaustedRef.current) {
        return [];
      }
      
      ongoingFetchRef.current = true;
      setIsFetchingSongs(true);
      
      try {
        const knownSongs = [
          currentSong,
          nextSongRef.current,
          ...(queueRef.current || []),
          ...(!initial ? (history || []) : []),
        ].filter(Boolean);
        const activeSearchSongs = [
          currentSong,
          nextSongRef.current,
          ...(queueRef.current || []),
        ].filter(Boolean);
        const excludeIds = [...new Set([
          currentSong?.videoId,
          nextSongRef.current?.videoId,
          ...(queueRef.current || []).map((song) => song?.videoId),
          ...(!initial
            ? (history || []).map((song) => song?.videoId)
            : []),
        ].filter(Boolean))];

        let data = [];
        let validData = [];
        const source = initial ? INITIAL : REFRESH;

        if (searchQueryRef.current) {
          knownSongs.forEach((song) => {
            if (song.videoId) seenSearchVideoIdsRef.current.add(song.videoId);
            const trackKey = getSongTrackKey(song);
            if (trackKey) seenSearchTrackKeysRef.current.add(trackKey);
          });

          const getSearchExcludeIds = () => [...new Set([
            ...excludeIds,
            ...seenSearchVideoIdsRef.current,
          ])];
          const rememberSearchResults = (songs) => {
            (Array.isArray(songs) ? songs : []).forEach((song) => {
              if (song?.videoId) seenSearchVideoIdsRef.current.add(song.videoId);
              const trackKey = getSongTrackKey(song);
              if (trackKey) seenSearchTrackKeysRef.current.add(trackKey);
            });
          };
          const filterSearchResults = (songs) => filterUniqueSongs(songs, {
            excludeIds: getSearchExcludeIds(),
            knownSongs,
            seenVideoIds: [...seenSearchVideoIdsRef.current],
            seenTrackKeys: [...seenSearchTrackKeysRef.current],
          });
          const requestSearch = async (query) => {
            try {
              return await searchService({
                query,
                options: { excludeIds: getSearchExcludeIds(), source },
              });
            } catch (error) {
              if (error?.name === 'CanceledError' || error?.name === 'AbortError') {
                return null;
              }
              throw error;
            }
          };

          cancelFetchSongs();
          const activeQuery = relatedSearchQueryRef.current || searchQueryRef.current;
          data = await requestSearch(activeQuery);
          if (data === null) return [];
          if (fetchSessionId !== searchSessionIdRef.current) return [];

          validData = filterSearchResults(data);
          rememberSearchResults(data);

          if (validData.length === 0) {
            if (relatedSearchQueryRef.current) {
              searchExhaustedRef.current = true;
            } else {
              const relatedQuery = getRelatedSearchQuery(
                activeSearchSongs,
                searchQueryRef.current
              );
              if (!relatedQuery) {
                searchExhaustedRef.current = true;
              } else {
                relatedSearchQueryRef.current = relatedQuery;
                data = await requestSearch(relatedQuery);
                if (data === null) return [];
                if (fetchSessionId !== searchSessionIdRef.current) return [];

                validData = filterSearchResults(data);
                rememberSearchResults(data);
                if (validData.length === 0) searchExhaustedRef.current = true;
              }
            }
          }
        } else {
          cancelSearch();

          try {
            data = await fetchSongsService({
              channelId,
              excludeIds,
              source,
            });
          } catch (error) {
            if (error?.name === 'CanceledError' || error?.name === 'AbortError') {
              return [];
            }
            throw error;
          }

          validData = Array.isArray(data)
            ? data.filter((song) => song?.videoId && !excludeIds.includes(song.videoId))
            : [];
        }

        if (validData.length > 0) {
          if (setAsCurrent) {
            setIsPlaying(false);
            setCurrentSong(validData[0]);
            setNextSong(validData[1] || null);
            setQueue(validData.slice(2));
          } else if (appendToQueue) {
            setQueue((prevQueue) => {
              const existingQueue = Array.isArray(prevQueue)
                ? prevQueue.filter(Boolean)
                : [];
              const currentNext = nextSongRef.current;
              const newSongs = filterUniqueSongs(validData, {
                knownSongs: [currentSong, currentNext, ...existingQueue].filter(Boolean),
              });
              const mergedQueue = [...existingQueue, ...newSongs];

              // If nextSong was null, promote the first new item
              if (!currentNext && mergedQueue.length > 0) {
                setNextSong(mergedQueue[0]);
                return mergedQueue.slice(1);
              }
              return mergedQueue;
            });
          }
        }

        return validData;
      } catch (error) {
        console.error('Error in fetchSongs:', error);
        if (error?.name !== 'CanceledError' && error?.name !== 'AbortError') {
          setBackendError(true);
        }
        return [];
      } finally {
        ongoingFetchRef.current = false;
        setIsFetchingSongs(false);
      }
      },
      [currentSelection?.channel?._id, currentSong, history, searchSessionId, setCurrentSong, setIsPlaying, setNextSong, setQueue, setIsFetchingSongs, setBackendError]
    );
    
    const fetchSongsForChannel = useCallback(
      (channelId) => {
        return fetchSongs({
          channelId,
          setAsCurrent: false,
          appendToQueue: false,
          initial: true,
        });
      },
      [fetchSongs]
    );
    
    /**
    * Shorthand to fetch more songs:
    * - If `setAsCurrent` is true, replace the currentSong/nextSong/queue with fresh results.
    * - Otherwise, append results to the existing queue.
    *
    * @param {boolean} setAsCurrent
    * @returns {void}
    */
    const fetchMoreSongs = useCallback(
      (setAsCurrent = false) => {
        fetchSongs({
          setAsCurrent,
          appendToQueue: !setAsCurrent,
          initial: false,
        });
      },
      [fetchSongs]
    );
    
    return {
      fetchSongs,
      fetchSongsForChannel,
      fetchMoreSongs,
    };
  }
