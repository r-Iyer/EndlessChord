import { useCallback } from 'react';
import { MINIMUM_QUEUE_SIZE } from '../constants/constants';
import { api } from '../services/apiService';

/**
 * Coordinates player controls and reports playback actions to the backend.
 * @param {Object} options - Player instance, playback state, and queue callbacks.
 */
export default function usePlayerHandlers({
  playerRef,
  isPlaying,
  setIsPlaying,
  currentSong,
  setCurrentSong,
  nextSong,
  setNextSong,
  queue,
  setQueue,
  fetchMoreSongs,
  history,
  setHistory,
  setCurrentTime,
  setPlayerReady,
  setShowInfo,
}) {
  const handlePlayerReady = (event) => {
    playerRef.current = event.target;
    setPlayerReady(true);
    event.target.playVideo();
  };

  /**
   * Seek to a specific time (in seconds) in the current video.
   */
  const handleSeek = useCallback(
    (time) => {
      if (!playerRef.current) return;
      playerRef.current?.seekTo(Math.floor(time), true);
    },
    [playerRef]
  );

  const recordSongAction = useCallback(async (songId, action) => {
    if (!songId) return;
    try {
      await api.post('/api/songs/played', {
        songIds: [songId],
        action,
      });
    } catch (error) {
      console.error(`Failed to record ${action} action:`, error);
    }
  }, []);

  /**
   * Skip to the previous song in the `history`. If history is empty:
   * - If the player instance supports seeking, restart the current song at 0.
   * - Else, do nothing.
   */
  const handlePreviousSong = useCallback(() => {
    setShowInfo(false);

    if (history.length > 0) {
      const prevSong = history[history.length - 1];
      setHistory((prev) => prev.slice(0, -1));
      if (nextSong) setQueue((q) => [nextSong, ...q]);
      setNextSong(currentSong);
      setCurrentSong(prevSong);
      setIsPlaying(false);
    } else if (playerRef.current?.seekTo) {
      playerRef.current.seekTo(0, true);
      setCurrentTime(0);
    }
  }, [currentSong, setShowInfo, history, playerRef, setHistory, nextSong, setQueue, setNextSong, setCurrentSong, setCurrentTime]);

  /**
   * Skip to the next song in the queue.
   * - If a nextSong exists, move currentSong to history, advance the queue, and fetch more if low.
   * - If no nextSong, force-fetch more songs from the API (true = immediate fetch).
   */
  const handleNextSong = useCallback((playedToEnd = false) => {
    if (currentSong?._id) {
      recordSongAction(currentSong._id, playedToEnd ? 'completed' : 'skipped');
    }

    setShowInfo(false);
    if (nextSong) {
      setHistory((prev) => [...prev, currentSong]);
      setCurrentSong(nextSong);
      setIsPlaying(false);
      const newNext = queue[0] || null;
      setNextSong(newNext);
      setQueue((q) => q.slice(1));
      if (queue.length < MINIMUM_QUEUE_SIZE) fetchMoreSongs();
    } else {
      fetchMoreSongs(true);
    }
  }, [currentSong, recordSongAction, setShowInfo, nextSong, setHistory, setCurrentSong, queue, setNextSong, setQueue, fetchMoreSongs]);

  /**
   * Skip to a “later” song: move currentSong & nextSong to history,
   * then promote the next from `queue`. Ensures both are recorded.
   */
  const handleLaterSong = useCallback(() => {
    if (currentSong?._id) recordSongAction(currentSong._id, 'skipped');

    if (queue.length >= 1) {
      setHistory((prev) => {
        const updated = [...prev];
        if (currentSong) updated.push(currentSong);
        if (nextSong) updated.push(nextSong);
        return updated;
      });

      const [laterSong, ...remaining] = queue;
      setCurrentSong(laterSong);
      setIsPlaying(false);
      const newNext = remaining[0] || null;
      setNextSong(newNext);
      setQueue(remaining.slice(1));
      if (remaining.length < MINIMUM_QUEUE_SIZE) fetchMoreSongs();
    } else {
      fetchMoreSongs(true);
    }
  }, [
    currentSong,
    nextSong,
    queue,
    setHistory,
    setCurrentSong,
    setNextSong,
    setQueue,
    fetchMoreSongs,
    recordSongAction,
  ]);

  /**
   * Request play or pause; the YouTube state event updates the UI state.
   */
  const togglePlayPause = useCallback(() => {
    if (!playerRef.current) return;
    isPlaying ? playerRef.current?.pauseVideo() : playerRef.current?.playVideo();
  }, [playerRef, isPlaying]);

  /**
   * Handle YouTube player state changes:
   * - PLAYING → hide info overlay, set isPlaying=true
   * - PAUSED  → show info overlay, set isPlaying=false
   * - ENDED   → automatically move to next song
   */
  const handlePlayerStateChange = useCallback(
    (event) => {
      switch (event.data) {
        case window.YT.PlayerState.PLAYING:
          setShowInfo(false);
          setIsPlaying(true);
          break;
        case window.YT.PlayerState.PAUSED:
          setShowInfo(true);
          setIsPlaying(false);
          break;
        case window.YT.PlayerState.ENDED:
          setIsPlaying(false);
          handleNextSong(true);
          break;
        default:
          break;
      }
    },
    [setShowInfo, setIsPlaying, handleNextSong]
  );

  /**
   * Handle any player errors by logging them and advancing to the next song.
   */
  const handlePlayerError = useCallback(
    (error) => {
      console.error('❌ Video Player Error:', error);
      handleNextSong();
    },
    [handleNextSong]
  );

  return {
    handleSeek,
    handlePreviousSong,
    handleNextSong,
    handleLaterSong,
    togglePlayPause,
    handlePlayerReady,
    handlePlayerStateChange,
    handlePlayerError,
  };
}