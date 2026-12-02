"use client";

import PageLoading from '@/components/PageLoading';
import React, { useState, useEffect, useCallback, useRef, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { 
  ArrowLeft, Star, Heart, Calendar, MapPin, Film, Tv, 
  Sparkles, ExternalLink, ChevronDown, ChevronUp, User,
  ChevronLeft, ChevronRight, X, ZoomIn, Flame, CheckCircle2
} from 'lucide-react';
import { 
  getPersonDetails, 
  getPersonCombinedCredits, 
  getPersonImages, 
  getImageUrl, 
  buildDetailUrl,
  matchesPersonRoleFilter,
  getPersonRoleFilterCounts,
  PersonCreditRoleFilter,
  TMDBPerson, 
  TMDBResult, 
  TMDBImage 
} from '@/utils/tmdb';
import { AsyncStorage } from '@/utils/storage';
import { useImagePalette, getReadableOnHex } from '@/utils/colorExtractor';
import MovieCard from '@/components/MovieCard';
import { MediaImage } from '@/components/MediaFallback';

function CastDetailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const idStr = searchParams.get('id');
  const personId = Number(idStr);

  const [person, setPerson] = useState<TMDBPerson | null>(null);
  const [credits, setCredits] = useState<TMDBResult[]>([]);
  const [personImages, setPersonImages] = useState<TMDBImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [isBioExpanded, setIsBioExpanded] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [activeTab, setActiveTab] = useState<'all' | 'movie' | 'tv'>('all');
  const [roleFilter, setRoleFilter] = useState<PersonCreditRoleFilter>('all');
  const [sortBy, setSortBy] = useState<'popular' | 'rating' | 'latest' | 'watched'>('popular');
  const [watchlistIds, setWatchlistIds] = useState<Set<number>>(new Set());
  const [watchedIds, setWatchedIds] = useState<Set<number>>(new Set());
  const [selectedImageIndex, setSelectedImageIndex] = useState<number | null>(null);
  const [isMounted, setIsMounted] = useState(false);
  const galleryScrollRef = useRef<HTMLDivElement>(null);

  // Ambient Color Extraction (Matches Watcher Android Cast Detail)
  const heroImagePath = person?.profile_path || (personImages.length > 0 ? personImages[0].file_path : null);
  const heroThumbUrl = heroImagePath ? getImageUrl(heroImagePath, 'w500') : null;
  const { palette } = useImagePalette(heroThumbUrl);
  const ambientBg = palette?.pastelDark || null;
  const dominantAccent = palette?.dominant || null;
  const onCastAccent = getReadableOnHex(dominantAccent || '#ffffff');

  // Ambient body background and root CSS sync (for navigation tab bar / sidebar)
  useEffect(() => {
    if (!ambientBg) return;
    document.documentElement.style.setProperty('--page-ambient-bg', ambientBg);
    if (dominantAccent) {
      document.documentElement.style.setProperty('--page-ambient-accent', dominantAccent);
    }
    const prevBg = document.body.style.backgroundColor;
    const prevBgImage = document.body.style.backgroundImage;
    const prevHtmlBg = document.documentElement.style.backgroundColor;
    const prevHtmlBgImage = document.documentElement.style.backgroundImage;

    document.documentElement.style.backgroundColor = ambientBg;
    document.documentElement.style.backgroundImage = 'none';
    document.body.style.backgroundColor = ambientBg;
    document.body.style.backgroundImage = 'none';
    document.documentElement.classList.add('is-ambient-page');
    document.body.classList.add('is-ambient-page');

    return () => {
      document.documentElement.style.removeProperty('--page-ambient-bg');
      document.documentElement.style.removeProperty('--page-ambient-accent');
      document.documentElement.style.backgroundColor = prevHtmlBg;
      document.documentElement.style.backgroundImage = prevHtmlBgImage;
      document.body.style.backgroundColor = prevBg;
      document.body.style.backgroundImage = prevBgImage;
      document.documentElement.classList.remove('is-ambient-page');
      document.body.classList.remove('is-ambient-page');
    };
  }, [ambientBg, dominantAccent]);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  useEffect(() => {
    if (selectedImageIndex !== null) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [selectedImageIndex]);

  // Keyboard controls for Lightbox
  useEffect(() => {
    if (selectedImageIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedImageIndex(null);
      } else if (e.key === 'ArrowLeft') {
        setSelectedImageIndex((prev) => 
          prev !== null ? (prev === 0 ? personImages.length - 1 : prev - 1) : null
        );
      } else if (e.key === 'ArrowRight') {
        setSelectedImageIndex((prev) => 
          prev !== null ? (prev === personImages.length - 1 ? 0 : prev + 1) : null
        );
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedImageIndex, personImages.length]);

  const scrollGallery = (direction: 'left' | 'right') => {
    if (galleryScrollRef.current) {
      const { scrollLeft, clientWidth } = galleryScrollRef.current;
      const scrollAmount = clientWidth * 0.6;
      galleryScrollRef.current.scrollTo({
        left: direction === 'left' ? scrollLeft - scrollAmount : scrollLeft + scrollAmount,
        behavior: 'smooth'
      });
    }
  };

  const loadFavoriteStatus = useCallback(async () => {
    try {
      const stored = await AsyncStorage.getItem('favoriteArtists');
      if (stored) {
        const list = JSON.parse(stored);
        setIsFavorite(list.some((item: any) => item.id === personId));
      }
      const mStr = await AsyncStorage.getItem('watchlist');
      if (mStr) {
        const mList = JSON.parse(mStr);
        setWatchlistIds(new Set(mList.map((i: any) => i.id)));
      }
    } catch {}
  }, [personId]);

  useEffect(() => {
    if (!personId) return;
    const fetchAll = async () => {
      setLoading(true);
      try {
        const [details, rawCredits, images] = await Promise.all([
          getPersonDetails(personId),
          getPersonCombinedCredits(personId),
          getPersonImages(personId),
        ]);
        setPerson(details);
        // Keep all titled credits cleanly (items without posters use MediaFallback)
        const validCredits = rawCredits.filter((c) => Boolean(c && c.id && (c.title || c.name)));
        setCredits(validCredits);
        setPersonImages(images);

        const favoriteProfilePath = details.profile_path || images.find((image: any) => image.file_path)?.file_path;
        if (favoriteProfilePath) {
          const storedArtists = await AsyncStorage.getItem('favoriteArtists');
          const artists = storedArtists ? JSON.parse(storedArtists) : [];
          if (Array.isArray(artists)) {
            const savedArtist = artists.find((artist: any) => Number(artist.id) === Number(details.id));
            if (savedArtist && !savedArtist.profile_path) {
              await AsyncStorage.setItem('favoriteArtists', JSON.stringify(
                artists.map((artist: any) => Number(artist.id) === Number(details.id)
                  ? { ...artist, profile_path: favoriteProfilePath }
                  : artist)
              ));
            }
          }
        }
      } catch (err) {
        console.error('Failed to load person details:', err);
      } finally {
        setLoading(false);
      }
    };

    const loadSavedLists = async () => {
      try {
        const [wStr, hStr] = await Promise.all([
          AsyncStorage.getItem('watchlist'),
          AsyncStorage.getItem('history'),
        ]);
        const wList = wStr ? JSON.parse(wStr) : [];
        const hList = hStr ? JSON.parse(hStr) : [];
        setWatchlistIds(new Set(wList.map((i: any) => Number(i.id || i.media_id))));
        setWatchedIds(new Set(hList.map((i: any) => Number(i.id || i.media_id))));
      } catch (e) {
        console.warn('Failed to load watchlist/history for cast page:', e);
      }
    };

    setActiveTab('all');
    setRoleFilter('all');
    fetchAll();
    loadFavoriteStatus();
    loadSavedLists();
  }, [personId, loadFavoriteStatus]);

  const toggleFavorite = async () => {
    if (!person) return;
    try {
      const stored = await AsyncStorage.getItem('favoriteArtists');
      let list = stored ? JSON.parse(stored) : [];
      const personId = Number(person.id);
      if (isFavorite) {
        list = list.filter((i: any) => Number(i.id) !== personId);
        setIsFavorite(false);
      } else {
        const now = Date.now();
        const artistItem = {
          id: personId,
          name: person.name,
          profile_path: person.profile_path || personImages.find((image: any) => image.file_path)?.file_path || null,
          known_for_department: person.known_for_department || null,
          popularity: person.popularity || 0,
          added_at: now,
          created_at: now,
        };
        // Prepend to the top of the list so newly favorited stars appear first
        list = [artistItem, ...list.filter((i: any) => Number(i.id) !== personId)];
        setIsFavorite(true);
      }
      await AsyncStorage.setItem('favoriteArtists', JSON.stringify(list));
    } catch (e) {
      console.error(e);
    }
  };

  const calculateAge = (birthday: string, deathday?: string | null) => {
    const start = new Date(birthday);
    const end = deathday ? new Date(deathday) : new Date();
    const age = end.getFullYear() - start.getFullYear();
    const m = end.getMonth() - start.getMonth();
    return m < 0 || (m === 0 && end.getDate() < start.getDate()) ? age - 1 : age;
  };

  const roleScopedCredits = React.useMemo(
    () => credits.filter((c) => matchesPersonRoleFilter(c, roleFilter)),
    [credits, roleFilter],
  );

  const roleFilterTabs = React.useMemo(() => {
    const counts = getPersonRoleFilterCounts(credits);
    const definitions: Array<{ key: PersonCreditRoleFilter; label: string }> = [
      { key: 'acting', label: 'Acting' },
      { key: 'producing', label: 'Producing' },
      { key: 'directing', label: 'Directing' },
      { key: 'writing', label: 'Writing' },
      { key: 'crew', label: 'Other Crew' },
    ];
    const specific = definitions
      .map((def) => ({ ...def, count: counts[def.key] }))
      .filter((def) => def.count > 0 || roleFilter === def.key);
    if (specific.length < 2) return [];
    return [{ key: 'all' as const, label: 'All Roles', count: credits.length }, ...specific];
  }, [credits, roleFilter]);

  const watchedCount = React.useMemo(() => {
    return roleScopedCredits.filter((c) => watchedIds.has(c.id)).length;
  }, [roleScopedCredits, watchedIds]);

  const filteredAndSortedCredits = React.useMemo(() => {
    let list = credits.filter((item) => {
      if (activeTab !== 'all' && item.media_type !== activeTab) return false;
      return matchesPersonRoleFilter(item, roleFilter);
    });

    if (sortBy === 'watched') {
      return list
        .filter((item) => watchedIds.has(item.id))
        .sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0));
    }

    if (sortBy === 'popular') {
      return list.sort((a, b) => {
        const popA = (a.popularity || 0) || ((a.vote_count || 0) * (a.vote_average || 0));
        const popB = (b.popularity || 0) || ((b.vote_count || 0) * (b.vote_average || 0));
        return popB - popA;
      });
    }

    if (sortBy === 'rating') {
      return list.sort((a, b) => {
        return (b.vote_average || 0) - (a.vote_average || 0) || ((b.vote_count || 0) - (a.vote_count || 0));
      });
    }

    if (sortBy === 'latest') {
      return list.sort((a, b) => {
        const dateA = a.release_date || a.first_air_date || '';
        const dateB = b.release_date || b.first_air_date || '';
        return dateB.localeCompare(dateA);
      });
    }

    return list;
  }, [credits, activeTab, roleFilter, sortBy, watchedIds]);

  if (loading) {
    return <PageLoading label="Loading cast details" />;
  }

  if (!person) {
    return (
      <div className="empty-state">
        <User size={36} />
        <p>Artist could not be found.</p>
        <button className="btn-secondary" onClick={() => router.back()}>Go Back</button>
      </div>
    );
  }

  return (
    <div 
      className={`cast-detail-page animate-fade-in-up ${ambientBg ? 'is-ambient' : ''}`}
      style={{
        ['--cast-ambient-bg' as any]: ambientBg || 'var(--bg-color)',
        ['--cast-ambient-accent' as any]: dominantAccent || 'var(--primary)',
        ['--cast-on-accent' as any]: onCastAccent,
        ...(dominantAccent ? { ['--primary' as any]: dominantAccent } : {}),
        position: 'relative',
        transition: 'background-color 0.4s ease',
      }}
    >
      {/* Header bar */}
      <div className="cast-nav-bar" style={{ position: 'relative', zIndex: 2 }}>
        <button className="back-btn glass" onClick={() => router.back()}>
          <ArrowLeft size={20} />
          <span>Back</span>
        </button>
        <button 
          className={`btn-secondary ${isFavorite ? 'favorite-active' : ''}`}
          onClick={toggleFavorite}
          style={{ marginLeft: 'auto', gap: 8 }}
        >
          <Heart size={18} fill={isFavorite ? "var(--primary)" : "none"} color={isFavorite ? "var(--primary)" : "currentColor"} />
          <span>{isFavorite ? 'Favorited' : 'Add to Favorites'}</span>
        </button>
      </div>

      {/* Profile Overview */}
      <div 
        className="cast-hero-panel glass-premium"
        style={{
          position: 'relative',
          zIndex: 2,
          borderColor: dominantAccent ? `${dominantAccent}44` : undefined,
        }}
      >
        <div 
          className="cast-avatar-large"
          style={dominantAccent ? {
            boxShadow: `0 16px 36px rgba(0, 0, 0, 0.5), 0 0 35px ${dominantAccent}33`,
          } : undefined}
        >
          <MediaImage
            path={person.profile_path}
            imageSize="w500"
            alt={person.name}
            variant="person"
            label={person.name}
            fallbackSize="lg"
            className="cast-photo-large"
            loading="eager"
          />
        </div>

        <div className="cast-meta-info">
          <h1 className="cast-title">{person.name}</h1>
          <div className="cast-badges">
            <span className="badge department">{person.known_for_department || 'Acting'}</span>
            {person.birthday && (
              <span className="badge age">
                <Calendar size={12} style={{ marginRight: 4 }} />
                {calculateAge(person.birthday, person.deathday)} years old {person.deathday ? '(Deceased)' : ''}
              </span>
            )}
            {person.place_of_birth && (
              <span className="badge location">
                <MapPin size={12} style={{ marginRight: 4 }} />
                {person.place_of_birth}
              </span>
            )}
            {person.popularity && (
              <span className="badge popularity">
                <Star size={12} fill="gold" stroke="gold" style={{ marginRight: 4 }} />
                {person.popularity.toFixed(1)} Pop
              </span>
            )}
          </div>

          {person.biography && (
            <div className="cast-bio-box">
              <h3>Biography</h3>
              <p className={`cast-bio-text ${!isBioExpanded ? 'clamped' : ''}`}>
                {person.biography}
              </p>
              {person.biography.length > 300 && (
                <button 
                  className="bio-toggle-btn" 
                  onClick={() => setIsBioExpanded(!isBioExpanded)}
                >
                  {isBioExpanded ? (
                    <>Show Less <ChevronUp size={14} /></>
                  ) : (
                    <>Read More <ChevronDown size={14} /></>
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Photo Gallery */}
      {personImages.length > 1 && (
        <div className="cast-gallery-section">
          <div className="gallery-header-row">
            <h2>Photos ({personImages.length})</h2>
            <div className="carousel-nav-arrows">
              <button className="nav-arrow-btn" onClick={() => scrollGallery('left')} aria-label="Scroll photos left">
                <ChevronLeft size={16} />
              </button>
              <button className="nav-arrow-btn" onClick={() => scrollGallery('right')} aria-label="Scroll photos right">
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div className="gallery-carousel-wrapper">
            <div className="cast-gallery-scroll" ref={galleryScrollRef}>
              {personImages.map((img, idx) => (
                <div 
                  key={idx} 
                  className="gallery-img-card glass"
                  onClick={() => setSelectedImageIndex(idx)}
                  title="Click to enlarge"
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedImageIndex(idx);
                    }
                  }}
                >
                  <img 
                    src={getImageUrl(img.file_path, 'w300')} 
                    alt={`${person.name} photo ${idx + 1}`} 
                    loading="lazy" 
                  />
                  <div className="gallery-hover-overlay">
                    <ZoomIn size={22} color="#ffffff" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Filmography Section */}
      <div className="cast-filmography-section">
        <div className="filmography-header">
          <div className="filmography-title-row">
            <h2>Filmography ({filteredAndSortedCredits.length})</h2>
            
            {/* Media Type Tabs: All, Movies, Shows */}
            <div className="tab-pills glass">
              <button 
                className={`tab-pill ${activeTab === 'all' ? 'active' : ''}`}
                onClick={() => setActiveTab('all')}
              >
                All ({roleScopedCredits.length})
              </button>
              <button 
                className={`tab-pill ${activeTab === 'movie' ? 'active' : ''}`}
                onClick={() => setActiveTab('movie')}
              >
                <Film size={14} /> Movies ({roleScopedCredits.filter(c => c.media_type === 'movie').length})
              </button>
              <button 
                className={`tab-pill ${activeTab === 'tv' ? 'active' : ''}`}
                onClick={() => setActiveTab('tv')}
              >
                <Tv size={14} /> Shows ({roleScopedCredits.filter(c => c.media_type === 'tv').length})
              </button>
            </div>
          </div>

          {roleFilterTabs.length > 0 && (
            <div className="role-pills glass">
              {roleFilterTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  className={`role-pill ${roleFilter === tab.key ? 'active' : ''}`}
                  onClick={() => setRoleFilter(tab.key)}
                >
                  <span>{tab.label}</span>
                  <span className="role-pill-count">{tab.count}</span>
                </button>
              ))}
            </div>
          )}

          {/* Sorting & Filter Tabs: Popular, Top Rated, Latest, Watched */}
          <div className="sort-pills glass">
            <button 
              className={`sort-pill ${sortBy === 'popular' ? 'active' : ''}`}
              onClick={() => setSortBy('popular')}
            >
              <Flame size={14} />
              <span>Popular</span>
            </button>
            <button 
              className={`sort-pill ${sortBy === 'rating' ? 'active' : ''}`}
              onClick={() => setSortBy('rating')}
            >
              <Star size={14} />
              <span>Top Rated</span>
            </button>
            <button 
              className={`sort-pill ${sortBy === 'latest' ? 'active' : ''}`}
              onClick={() => setSortBy('latest')}
            >
              <Calendar size={14} />
              <span>Latest</span>
            </button>
            <button 
              className={`sort-pill ${sortBy === 'watched' ? 'active' : ''}`}
              onClick={() => setSortBy('watched')}
            >
              <CheckCircle2 size={14} />
              <span>Watched {watchedCount > 0 ? `(${watchedCount})` : ''}</span>
            </button>
          </div>
        </div>

        {filteredAndSortedCredits.length === 0 ? (
          <div className="empty-filmography-state glass">
            <CheckCircle2 size={36} className="empty-icon" />
            <p>
              {sortBy === 'watched'
                ? `You haven't watched any titles featuring ${person.name} yet.`
                : 'No titles found for this category.'}
            </p>
          </div>
        ) : (
          <div className="media-grid">
            {filteredAndSortedCredits.map((item) => {
              const titleText = item.title || item.name || 'Untitled';
              const roleLabel = item.character || item.job || null;
              return (
                <div key={`${item.media_type}-${item.id}`} className="cast-credit-card">
                  <MovieCard
                    item={item}
                    isAdded={watchlistIds.has(item.id)}
                    isWatched={watchedIds.has(item.id)}
                    toggleWatchlist={async (it, e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      try {
                        const currentStr = await AsyncStorage.getItem('watchlist');
                        let currentList = currentStr ? JSON.parse(currentStr) : [];
                        const targetId = Number(it.id);
                        if (currentList.some((i: any) => Number(i.id) === targetId)) {
                          currentList = currentList.filter((i: any) => Number(i.id) !== targetId);
                          setWatchlistIds(prev => {
                            const next = new Set(prev);
                            next.delete(targetId);
                            return next;
                          });
                        } else {
                          const itemToSave = {
                            ...it,
                            id: targetId,
                            media_type: it.media_type || 'movie',
                            added_at: Date.now(),
                          };
                          currentList = [itemToSave, ...currentList.filter((i: any) => Number(i.id) !== targetId)];
                          setWatchlistIds(prev => new Set(prev).add(targetId));
                        }
                        await AsyncStorage.setItem('watchlist', JSON.stringify(currentList));
                      } catch {}
                    }}
                  />
                  <div className="cast-credit-meta">
                    <Link href={buildDetailUrl(item)} className="cast-credit-title" title={titleText}>
                      {titleText}
                    </Link>
                    {roleLabel && (
                      <span className="cast-credit-role" title={roleLabel}>
                        {roleLabel}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Lightbox / Enlarged Photo Modal */}
      {isMounted && selectedImageIndex !== null && personImages[selectedImageIndex] && createPortal(
        <div 
          className="lightbox-backdrop"
          onClick={() => setSelectedImageIndex(null)}
        >
          <div className="lightbox-content" onClick={(e) => e.stopPropagation()}>
            <div className="lightbox-header">
              <span className="lightbox-counter">
                {selectedImageIndex + 1} / {personImages.length}
              </span>
              <button 
                className="lightbox-close-btn" 
                onClick={() => setSelectedImageIndex(null)}
                aria-label="Close image preview"
              >
                <X size={20} />
              </button>
            </div>

            <div className="lightbox-image-wrap">
              <img 
                src={getImageUrl(personImages[selectedImageIndex].file_path, 'original')} 
                alt={`${person.name} enlarged photo ${selectedImageIndex + 1}`}
                className="lightbox-img" 
              />
            </div>

            {personImages.length > 1 && (
              <>
                <button 
                  className="lightbox-nav-btn prev"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedImageIndex((prev) => 
                      prev !== null ? (prev === 0 ? personImages.length - 1 : prev - 1) : 0
                    );
                  }}
                  aria-label="Previous photo"
                >
                  <ChevronLeft size={26} />
                </button>
                <button 
                  className="lightbox-nav-btn next"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedImageIndex((prev) => 
                      prev !== null ? (prev === personImages.length - 1 ? 0 : prev + 1) : 0
                    );
                  }}
                  aria-label="Next photo"
                >
                  <ChevronRight size={26} />
                </button>
              </>
            )}
          </div>
        </div>,
        document.body
      )}

      <style jsx>{`
        .cast-detail-page {
          max-width: 1300px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 30px;
          padding: 24px 32px 120px 32px;
          box-sizing: border-box;
          min-height: 100vh;
        }

        @media (max-width: 768px) {
          .cast-detail-page {
            padding: 16px 16px 130px 16px;
          }
        }

        .cast-detail-page.is-ambient {
          color-scheme: dark !important;
          --foreground: #ffffff !important;
          --foreground-muted: rgba(255, 255, 255, 0.72) !important;
          --card-bg: rgba(255, 255, 255, 0.08) !important;
          --card-border: rgba(255, 255, 255, 0.14) !important;
          --input-bg: rgba(255, 255, 255, 0.1) !important;
          --input-border: rgba(255, 255, 255, 0.18) !important;
          color: #ffffff !important;
        }

        .cast-detail-page.is-ambient :global(.card-title),
        .cast-detail-page.is-ambient :global(.card-title-link) {
          color: rgba(255, 255, 255, 0.9) !important;
        }
        .cast-detail-page.is-ambient :global(.movie-card-container:hover .card-title) {
          color: #ffffff !important;
        }

        .cast-detail-page.is-ambient :global(.tab-btn) {
          background: rgba(255, 255, 255, 0.09) !important;
          color: rgba(255, 255, 255, 0.78) !important;
          border: none !important;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.25) !important;
        }
        .cast-detail-page.is-ambient :global(.tab-btn.active) {
          background: var(--primary) !important;
          color: var(--cast-on-accent, #ffffff) !important;
          box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35) !important;
        }

        .cast-detail-page.is-ambient :global(.cast-hero-panel) {
          background: rgba(255, 255, 255, 0.06) !important;
          border: none !important;
          box-shadow: 0 18px 44px rgba(0, 0, 0, 0.42) !important;
          backdrop-filter: blur(28px) saturate(190%) !important;
          -webkit-backdrop-filter: blur(28px) saturate(190%) !important;
        }

        .cast-detail-page.is-ambient :global(.cast-title),
        .cast-detail-page.is-ambient :global(.section-title),
        .cast-detail-page.is-ambient :global(h1),
        .cast-detail-page.is-ambient :global(h2),
        .cast-detail-page.is-ambient :global(h3) {
          color: #ffffff !important;
        }

        .cast-detail-page.is-ambient :global(.cast-bio-text),
        .cast-detail-page.is-ambient :global(p) {
          color: rgba(255, 255, 255, 0.8) !important;
        }

        .cast-detail-page.is-ambient :global(.badge) {
          background: rgba(255, 255, 255, 0.09) !important;
          color: rgba(255, 255, 255, 0.9) !important;
          border: none !important;
          box-shadow: 0 3px 10px rgba(0, 0, 0, 0.25) !important;
        }

        .cast-detail-page.is-ambient :global(.back-btn),
        .cast-detail-page.is-ambient :global(.btn-secondary) {
          background: rgba(255, 255, 255, 0.09) !important;
          color: #ffffff !important;
          border: none !important;
          box-shadow: 0 6px 18px rgba(0, 0, 0, 0.3) !important;
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
        }

        .cast-detail-page.is-ambient :global(.back-btn:hover),
        .cast-detail-page.is-ambient :global(.btn-secondary:hover) {
          background: rgba(255, 255, 255, 0.18) !important;
          box-shadow: 0 8px 22px rgba(0, 0, 0, 0.38) !important;
        }
        .cast-nav-bar {
          display: flex;
          align-items: center;
        }
        .back-btn {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          color: var(--foreground);
          background: var(--card-bg);
          padding: 8px 16px;
          border-radius: 12px;
          cursor: pointer;
          border: 1px solid var(--card-border);
          font-weight: 500;
          transition: var(--transition-smooth);
        }
        .back-btn:hover {
          background: var(--sidebar-hover);
        }
        .cast-hero-panel {
          display: flex;
          gap: 32px;
          padding: 30px;
          border-radius: var(--border-radius-lg);
        }
        @media (max-width: 768px) {
          .cast-hero-panel {
            flex-direction: column;
            align-items: center;
            text-align: center;
          }
        }
        .cast-avatar-large {
          flex-shrink: 0;
          width: 220px;
          height: 310px;
          border-radius: var(--border-radius-md);
          overflow: hidden;
          box-shadow: 0 12px 30px rgba(0,0,0,0.5);
          border: 1px solid var(--card-border);
        }
        .cast-photo-large {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
        .cast-meta-info {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .cast-title {
          font-size: 32px;
          font-weight: 700;
        }
        .cast-badges {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
        }
        .badge {
          display: inline-flex;
          align-items: center;
          background: var(--badge-bg);
          border: 1px solid var(--badge-border);
          padding: 6px 12px;
          border-radius: 10px;
          font-size: 13px;
          color: var(--foreground-muted);
        }
        .cast-bio-box {
          margin-top: 10px;
        }
        .cast-bio-box h3 {
          font-size: 16px;
          font-weight: 600;
          margin-bottom: 8px;
          color: var(--foreground);
        }
        .cast-bio-text {
          font-size: 14px;
          line-height: 1.7;
          color: var(--foreground-muted);
        }
        .cast-bio-text.clamped {
          display: -webkit-box;
          -webkit-line-clamp: 4;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .bio-toggle-btn {
          margin-top: 8px;
          background: transparent;
          border: none;
          color: var(--primary);
          cursor: pointer;
          font-weight: 600;
          font-size: 13px;
          display: inline-flex;
          align-items: center;
          gap: 4px;
        }
        .cast-gallery-section {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }
        .gallery-header-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .cast-gallery-section h2, .filmography-header h2 {
          font-size: 20px;
          font-weight: 600;
        }
        .carousel-nav-arrows {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .nav-arrow-btn {
          width: 28px;
          height: 28px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.12) !important;
          backdrop-filter: blur(12px) !important;
          -webkit-backdrop-filter: blur(12px) !important;
          border: 1px solid rgba(255, 255, 255, 0.22) !important;
          color: #ffffff !important;
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25) !important;
          transition: var(--transition-fast);
        }
        .nav-arrow-btn:hover {
          background: var(--primary) !important;
          border-color: var(--primary) !important;
          color: #ffffff !important;
          box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35) !important;
        }
        .gallery-carousel-wrapper {
          position: relative;
          margin: 0;
          width: 100%;
        }
        .cast-gallery-scroll {
          display: flex;
          gap: 14px;
          overflow-x: auto;
          padding: 6px 0 16px 0;
          scrollbar-width: none;
        }
        .cast-gallery-scroll::-webkit-scrollbar {
          display: none;
        }
        .nav-btn {
          position: absolute;
          top: 50%;
          transform: translateY(-50%);
          width: 38px;
          height: 38px;
          border-radius: 50%;
          background: var(--card-bg);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border: 1px solid var(--card-border);
          color: var(--foreground);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          opacity: 0.85;
          box-shadow: 0 4px 18px var(--shadow-color);
          transition: all 0.2s ease-in-out;
          z-index: 10;
        }
        .nav-btn:hover {
          background: var(--primary);
          border-color: var(--primary);
          transform: translateY(-50%) scale(1.1);
          opacity: 1;
        }
        .nav-btn.prev-btn { left: 4px; }
        .nav-btn.next-btn { right: 4px; }
        @media (max-width: 768px) {
          .nav-btn { display: none; }
        }
        .gallery-img-card {
          flex: 0 0 140px;
          width: 140px;
          min-width: 140px;
          max-width: 140px;
          height: 200px;
          border-radius: 12px;
          overflow: hidden;
          cursor: pointer;
          position: relative;
          transition: var(--transition-smooth);
        }
        .gallery-img-card:hover {
          transform: translateY(-4px) scale(1.03);
          border-color: var(--primary);
          box-shadow: 0 8px 24px rgba(229, 9, 20, 0.25);
        }
        .gallery-img-card img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
          transition: transform 0.3s ease;
        }
        .gallery-img-card:hover img {
          transform: scale(1.06);
        }
        .gallery-hover-overlay {
          position: absolute;
          inset: 0;
          background: rgba(0, 0, 0, 0.45);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          display: flex;
          align-items: center;
          justify-content: center;
          opacity: 0;
          transition: var(--transition-fast);
        }
        .gallery-img-card:hover .gallery-hover-overlay {
          opacity: 1;
        }

        /* Lightbox Fullscreen Modal */
        :global(.lightbox-backdrop) {
          position: fixed !important;
          top: 0 !important;
          left: 0 !important;
          right: 0 !important;
          bottom: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          background: rgba(0, 0, 0, 0.92) !important;
          backdrop-filter: blur(20px) !important;
          -webkit-backdrop-filter: blur(20px) !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          z-index: 999999 !important;
          padding: 24px !important;
          box-sizing: border-box !important;
          animation: fadeIn 0.2s ease-out;
        }

        :global(.lightbox-content) {
          position: relative !important;
          max-width: 90vw !important;
          max-height: 90vh !important;
          display: flex !important;
          flex-direction: column !important;
          align-items: center !important;
          justify-content: center !important;
        }

        :global(.lightbox-header) {
          position: absolute !important;
          top: -48px !important;
          left: 0 !important;
          right: 0 !important;
          display: flex !important;
          justify-content: space-between !important;
          align-items: center !important;
        }

        :global(.lightbox-counter) {
          font-size: 14px !important;
          font-weight: 600 !important;
          color: rgba(255, 255, 255, 0.85) !important;
          letter-spacing: 0.5px !important;
        }

        :global(.lightbox-close-btn) {
          width: 36px !important;
          height: 36px !important;
          border-radius: 50% !important;
          background: rgba(255, 255, 255, 0.12) !important;
          backdrop-filter: blur(12px) !important;
          -webkit-backdrop-filter: blur(12px) !important;
          border: 1px solid rgba(255, 255, 255, 0.2) !important;
          color: #ffffff !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          cursor: pointer !important;
          transition: var(--transition-fast) !important;
        }

        :global(.lightbox-close-btn:hover) {
          background: var(--primary) !important;
          border-color: var(--primary) !important;
          transform: scale(1.1) !important;
        }

        :global(.lightbox-image-wrap) {
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          max-height: calc(88vh - 50px) !important;
          border-radius: 12px !important;
          overflow: hidden !important;
          box-shadow: 0 20px 60px rgba(0, 0, 0, 0.8) !important;
          border: 1px solid rgba(255, 255, 255, 0.1) !important;
        }

        :global(.lightbox-img) {
          max-width: 85vw !important;
          max-height: calc(88vh - 50px) !important;
          object-fit: contain !important;
          border-radius: 12px !important;
          display: block !important;
          user-select: none !important;
        }

        :global(.lightbox-nav-btn) {
          position: absolute !important;
          top: 50% !important;
          transform: translateY(-50%) !important;
          width: 48px !important;
          height: 48px !important;
          border-radius: 50% !important;
          background: rgba(20, 20, 24, 0.85) !important;
          backdrop-filter: blur(10px) !important;
          -webkit-backdrop-filter: blur(10px) !important;
          border: 1px solid rgba(255, 255, 255, 0.2) !important;
          color: #ffffff !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          cursor: pointer !important;
          transition: var(--transition-fast) !important;
          z-index: 10 !important;
        }

        :global(.lightbox-nav-btn:hover) {
          background: var(--primary) !important;
          border-color: var(--primary) !important;
          transform: translateY(-50%) scale(1.1) !important;
        }

        :global(.lightbox-nav-btn.prev) {
          left: -64px !important;
        }

        :global(.lightbox-nav-btn.next) {
          right: -64px !important;
        }

        @media (max-width: 820px) {
          :global(.lightbox-nav-btn.prev) { left: 10px !important; }
          :global(.lightbox-nav-btn.next) { right: 10px !important; }
        }

        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        .cast-filmography-section {
          display: flex;
          flex-direction: column;
          gap: 20px;
        }
        .filmography-header {
          display: flex;
          flex-direction: column;
          gap: 14px;
        }
        .filmography-title-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 14px;
        }
        .tab-pills {
          display: inline-flex;
          padding: 4px;
          border-radius: 12px;
          gap: 4px;
        }
        .tab-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 14px;
          border-radius: 8px;
          background: transparent;
          border: none;
          color: var(--foreground-muted);
          font-size: 13px;
          cursor: pointer;
          transition: var(--transition-fast);
        }
        .tab-pill.active {
          background: var(--primary);
          color: #fff;
          font-weight: 600;
        }
        .sort-pills {
          display: inline-flex;
          align-items: center;
          padding: 4px;
          border-radius: 12px;
          gap: 6px;
          flex-wrap: wrap;
        }
        .sort-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 14px;
          border-radius: 8px;
          background: transparent;
          border: none;
          color: var(--foreground-muted);
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          transition: var(--transition-fast);
        }
        .sort-pill:hover {
          color: var(--foreground);
          background: rgba(255, 255, 255, 0.06);
        }
        .sort-pill.active {
          background: var(--cast-ambient-accent, var(--primary));
          color: #fff;
          font-weight: 600;
        }
        .role-pills {
          display: inline-flex;
          align-items: center;
          padding: 4px;
          border-radius: 12px;
          gap: 6px;
          flex-wrap: wrap;
          align-self: flex-start;
        }
        .role-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 12px;
          border-radius: 8px;
          background: transparent;
          border: none;
          color: var(--foreground-muted);
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          transition: var(--transition-fast);
        }
        .role-pill:hover {
          color: var(--foreground);
          background: rgba(255, 255, 255, 0.06);
        }
        .role-pill.active {
          background: var(--cast-ambient-accent, var(--primary));
          color: var(--cast-on-accent, #ffffff);
          font-weight: 600;
        }
        .role-pill-count {
          opacity: 0.78;
          font-size: 11.5px;
        }
        .cast-credit-card {
          display: flex;
          flex-direction: column;
          min-width: 0;
        }
        .cast-credit-meta {
          display: flex;
          flex-direction: column;
          gap: 2px;
          padding: 6px 2px 0;
          min-width: 0;
        }
        .cast-credit-title {
          font-size: 13.5px;
          font-weight: 600;
          line-height: 1.3;
          color: var(--foreground);
          text-decoration: none;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .cast-credit-title:hover {
          text-decoration: underline;
        }
        .cast-credit-role {
          font-size: 12px;
          line-height: 1.3;
          color: var(--foreground-muted);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .empty-filmography-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 48px 24px;
          border-radius: 16px;
          gap: 12px;
          color: var(--foreground-muted);
          text-align: center;
        }
        .empty-icon {
          color: var(--foreground-muted);
          opacity: 0.6;
        }
      `}</style>
    </div>
  );
}

export default function CastPage() {
  return <Suspense fallback={<PageLoading label="Loading cast details" />}><CastDetailContent /></Suspense>;
}
