import { useCallback, useEffect, useRef } from 'react';
import { fetchChannels } from '../services/channelService';
import { getAlbums } from '../services/albumService.js';
import { getSongById } from '../services/songService.js';
import { DEFAULT_CHANNEL } from '../constants/constants';

/**
 * Loads initial channels, albums, and URL-selected content.
 * Stale requests cannot update state after a newer load or unmount.
 */
const useInitialLoad = ({
  setChannels,
  setAlbums,
  getSearchFromURL,
  handleSearch,
  selectChannel,
  selectAlbum,
  setCurrentSelection,
  setIsLoading,
  setCurrentSong,
  setNextSong,
  setQueue,
  user,
  fetchSongsForChannel,
  fetchSearchResults
}) => {
  const hasLoadedRef = useRef(false);
  const mountedRef = useRef(false);
  const loadIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadIdRef.current += 1;
    };
  }, []);
  
  useEffect(() => {
    hasLoadedRef.current = false;
  }, [user]);
  
  const loadInitialData = useCallback(async () => {
    if (hasLoadedRef.current) return;
    hasLoadedRef.current = true;
    const loadId = ++loadIdRef.current;
    const isCurrentLoad = () => mountedRef.current && loadIdRef.current === loadId;
    
    // Read all URL params
    const params = new URLSearchParams(window.location.search);
    const urlSongId = params.get('songId');
    const isSharedSong = params.get('shared') === '1';
    const urlChannelOrAlbum = params.get('channel');
    const urlSearchQuery = getSearchFromURL();
    
    const slugify = (name) => name.replace(/\s+/g, '-').toLowerCase();
    
    try {
      setIsLoading(true);
      
      // Fetch channels and albums in parallel
      const [channels, albums] = await Promise.all([
        fetchChannels(),
        user?.email ? getAlbums() : Promise.resolve([]),
      ]);
      
      if (!isCurrentLoad()) return;
      
      setChannels(channels || []);
      setAlbums(albums || []);
      
      // Handle search from URL (without songId)
      if (urlSearchQuery && !urlSongId) {
        await handleSearch(urlSearchQuery);
        return;
      }
      
      // Handle songId only for an explicit shared link
      if (urlSongId && isSharedSong) {
        const song = await getSongById(urlSongId);
        if (song && isCurrentLoad()) {
          // Immediately set currentSong for instant playback
          setCurrentSong(song);
          
          // Reset queue and nextSong immediately, they will be updated asynchronously
          setNextSong(null);
          setQueue([]);
          
          // Start fetching queue and nextSong in the background (doesn't block playback)
          void (async () => {
            try {
              if (urlChannelOrAlbum) {
                const channel = channels.find(c => slugify(c.name) === slugify(urlChannelOrAlbum));
                if (channel) {
                  const songs = await fetchSongsForChannel(channel._id);
                  const filtered = (songs || []).filter(s => s._id !== song._id);
                  if (isCurrentLoad()) {
                    setQueue(filtered.slice(1));
                    setNextSong(filtered.length > 0 ? filtered[0] : null);
                    setCurrentSelection({ type: 'channel', channel, album: null });
                  }
                  return;
                }
              }

              if (urlSearchQuery) {
                const searchSongs = await fetchSearchResults({
                  query: urlSearchQuery,
                  options: { excludeIds: [song.videoId] },
                });
                if (isCurrentLoad()) {
                  setQueue(searchSongs || []);
                  setNextSong((searchSongs && searchSongs[0]) || null);
                  setCurrentSelection(null);
                }
                return;
              }

              if (isCurrentLoad()) {
                setQueue([]);
                setNextSong(null);
              }
            } catch (error) {
              if (isCurrentLoad() && error?.name !== 'AbortError' && error?.code !== 'ERR_CANCELED') {
                console.error('Shared song queue load failed:', error);
              }
            }
          })();

          return;
        } else {
          console.warn('Invalid or missing songId in URL, skipping to default channel/album');
          // Do NOT return — continue to fetch regular song list
        }
      }

      // Handle direct channel or album selection
      let foundChannel = null;
      let foundAlbum = null;

      if (urlChannelOrAlbum) {
        foundChannel = channels.find(c => slugify(c.name) === slugify(urlChannelOrAlbum));
        if (!foundChannel) {
          foundAlbum = albums.find(a => a._id === urlChannelOrAlbum);
        }
      }

      if (foundChannel) {
        await selectChannel(foundChannel._id);
        if (isCurrentLoad()) {
          setCurrentSelection({ type: 'channel', channel: foundChannel, album: null });
        }
      } else if (foundAlbum) {
        await selectAlbum(foundAlbum);
        if (isCurrentLoad()) {
          setCurrentSelection({ type: 'album', channel: null, album: foundAlbum });
        }
      } else {
        const defaultChannel = channels.find(c => c.name === DEFAULT_CHANNEL) || channels[0];
        if (defaultChannel) {
          await selectChannel(defaultChannel._id);
          if (isCurrentLoad()) {
            setCurrentSelection({ type: 'channel', channel: defaultChannel, album: null });
          }
        }
      }
    } catch (err) {
      if (isCurrentLoad() && err?.code !== 'ERR_CANCELED') {
        console.error('Initial load failed:', err);
      }
    } finally {
      if (isCurrentLoad()) setIsLoading(false);
    }
  }, [
    fetchSearchResults,
    fetchSongsForChannel,
    getSearchFromURL,
    handleSearch,
    selectAlbum,
    selectChannel,
    setAlbums,
    setChannels,
    setCurrentSelection,
    setCurrentSong,
    setIsLoading,
    setNextSong,
    setQueue,
    user,
  ]);
  
  return { loadInitialData };
};

export default useInitialLoad;
