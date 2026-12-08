import type { PlayerServer } from './playerPreferences';

export const PROVIDERS: ReadonlyArray<{ id: PlayerServer; label: string }> = [
  { id: 'vidy', label: 'Vidy' },
  { id: 'vidlink', label: 'VidLink' },
  { id: 'atlantic', label: 'Atlantic' },
  { id: 'movy', label: 'Movy' },
];

export const getProviderLabel = (server: PlayerServer): string =>
  PROVIDERS.find((p) => p.id === server)?.label ?? 'Vidy';

export const getNextProvider = (current: PlayerServer): PlayerServer => {
  const index = PROVIDERS.findIndex((p) => p.id === current);
  if (index === -1) return PROVIDERS[0].id;
  return PROVIDERS[(index + 1) % PROVIDERS.length].id;
};

export const buildProviderUrl = (
  provider: PlayerServer,
  tmdbId: number,
  mediaType: 'movie' | 'tv',
  season: number,
  episode: number,
  savedSecs: number,
): string => {
  const progressParam = savedSecs > 10 ? `&progress=${savedSecs}` : '';
  if (provider === 'vidy') {
    return mediaType === 'tv'
      ? `https://www.vidy.st/tv/${tmdbId}/${season}/${episode}?color=E50914&nextEpisode=true&episodeSelector=true&autoplayNextEpisode=true&autoplay=true&autoplay=1&autoPlay=true${progressParam}`
      : `https://www.vidy.st/movie/${tmdbId}?color=E50914&autoplay=true&autoplay=1&autoPlay=true${progressParam}`;
  }
  if (provider === 'vidlink') {
    return mediaType === 'tv'
      ? `https://vidlink.pro/tv/${tmdbId}/${season}/${episode}?autoplay=true&autoplay=1&autoPlay=true`
      : `https://vidlink.pro/movie/${tmdbId}?autoplay=true&autoplay=1&autoPlay=true`;
  }
  if (provider === 'atlantic') {
    return mediaType === 'tv'
      ? `https://atlantic.st/embed/tv/${tmdbId}/${season}/${episode}?autoplay=true&autoplay=1`
      : `https://atlantic.st/embed/movie/${tmdbId}?autoplay=true&autoplay=1`;
  }
  // movy
  return mediaType === 'tv'
    ? `https://www.movy.sx/tv/${tmdbId}/${season}/${episode}?autoplay=true&autoplay=1`
    : `https://www.movy.sx/movie/${tmdbId}?autoplay=true&autoplay=1`;
};
