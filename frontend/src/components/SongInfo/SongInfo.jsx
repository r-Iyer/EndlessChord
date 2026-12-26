import { useEffect, useState, useRef } from "react";
import "./SongInfo.css";

export default function SongInfo({ song, nextSong, laterSong, visible, onNext, onLater }) {
  const [showNext, setShowNext] = useState(false);
  const [isMobilePortrait, setIsMobilePortrait] = useState(
    () => window.innerWidth < 768 && window.innerHeight > window.innerWidth
  );

  const nextRef = useRef(null);
  const laterRef = useRef(null);

  useEffect(() => {
    const updateViewportMode = () => {
      setIsMobilePortrait(window.innerWidth < 768 && window.innerHeight > window.innerWidth);
    };

    window.addEventListener('resize', updateViewportMode);
    window.addEventListener('orientationchange', updateViewportMode);
    return () => {
      window.removeEventListener('resize', updateViewportMode);
      window.removeEventListener('orientationchange', updateViewportMode);
    };
  }, []);

  const shouldShowInfo = visible || isMobilePortrait;

  useEffect(() => {
    setShowNext(false);
    if (shouldShowInfo && (nextSong || laterSong)) {
      const timer = setTimeout(() => setShowNext(true), 200);
      return () => clearTimeout(timer);
    }
  }, [shouldShowInfo, nextSong, laterSong]);

  if (!song) return null;

  const uploadedAt = song.youtubeMetadata?.publishedAt
    ? new Date(song.youtubeMetadata.publishedAt)
    : null;
  const uploadedDate = uploadedAt && !Number.isNaN(uploadedAt.getTime())
    ? uploadedAt.toLocaleDateString()
    : '';

  const handleNextKeyDown = (e) => {
    if (e.code === 'ArrowRight' && laterRef.current) {
      e.preventDefault();
      laterRef.current.focus();
    }
  };

  const handleLaterKeyDown = (e) => {
    if (e.code === 'ArrowLeft' && nextRef.current) {
      e.preventDefault();
      nextRef.current.focus();
    }
  };

  return (
    <div className={`song-info-container ${shouldShowInfo ? "visible" : "hidden"}`}>
      <div className="song-info-content">
        {/* Current Song Info */}
        <div className="current-song">
          <div className="song-details">
            <h2 className="song-title">{song.title}</h2>
            <p className="song-artist">{song.artist}</p>

            <div className="song-metadata">
              {song.youtubeMetadata?.channelTitle && (
                <p className="metadata-item">
                  <span className="metadata-label">YouTube channel:</span>
                  <span className="metadata-value">{song.youtubeMetadata.channelTitle}</span>
                </p>
              )}
              {uploadedDate && (
                <p className="metadata-item">
                  <span className="metadata-label">Uploaded:</span>
                  <span className="metadata-value">{uploadedDate}</span>
                </p>
              )}
              {song.album && (
                <p className="metadata-item">
                  <span className="metadata-label">Album:</span>
                  <span className="metadata-value">{song.album}</span>
                </p>
              )}
              {song.year && (
                <p className="metadata-item">
                  <span className="metadata-label">Year:</span>
                  <span className="metadata-value">{song.year}</span>
                </p>
              )}
              {song.composer && (
                <p className="metadata-item">
                  <span className="metadata-label">Music:</span>
                  <span className="metadata-value">{song.composer}</span>
                </p>
              )}
              {song.genre && song.genre.length > 0 && (
                <p className="metadata-item">
                  <span className="metadata-label">Genre:</span>
                  <span className="metadata-value">{song.genre[0]}</span>
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Next and Later songs preview */}
        {showNext && (nextSong || laterSong) && (
          <div className="upcoming-songs">
            {nextSong && (
              <button
                className="next-song song-button"
                onClick={onNext}
                onKeyDown={handleNextKeyDown}
                ref={nextRef}
                aria-label={`Play next song: ${nextSong.title}`}
              >
                <div className="queue-label next-label">Next</div>
                <div className="queue-title">{nextSong.title}</div>
                <div className="queue-artist">{nextSong.artist}</div>
                {nextSong.album && <div className="queue-album">Album: {nextSong.album}</div>}
              </button>
            )}
            {laterSong && (
              <button
                className="later-song song-button"
                onClick={onLater}
                onKeyDown={handleLaterKeyDown}
                ref={laterRef}
                aria-label={`Play later song: ${laterSong.title}`}
              >
                <div className="queue-label later-label">Later</div>
                <div className="queue-title">{laterSong.title}</div>
                <div className="queue-artist">{laterSong.artist}</div>
                {laterSong.album && <div className="queue-album">Album: {laterSong.album}</div>}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
