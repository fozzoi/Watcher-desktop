"use client";

import React, { useEffect, useState } from 'react';
import { Film, Tv, User } from 'lucide-react';
import { getImageUrl, isFallbackImageUrl } from '@/utils/tmdb';

export type MediaFallbackVariant = 'person' | 'poster' | 'backdrop' | 'still' | 'tv';

const DARK_GRADIENTS = [
  'linear-gradient(145deg, #25293A 0%, #171923 55%, #101219 100%)',
  'linear-gradient(145deg, #2A2538 0%, #1A1724 55%, #110F18 100%)',
  'linear-gradient(145deg, #222D38 0%, #151D26 55%, #0E141B 100%)',
  'linear-gradient(145deg, #2E2630 0%, #1D1820 55%, #131016 100%)',
  'linear-gradient(145deg, #232B34 0%, #161C24 55%, #0F131A 100%)',
];

function hashIndex(seed: string | null | undefined, modulo: number): number {
  const s = (seed || 'watcher').trim();
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) {
    hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % modulo;
}

function getInitials(label?: string | null): string {
  const words = String(label || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] || ''}${words[words.length - 1][0] || ''}`.toUpperCase();
}

export interface MediaFallbackProps {
  variant?: MediaFallbackVariant;
  label?: string | null;
  showLabel?: boolean;
  compact?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  style?: React.CSSProperties;
}

export function MediaFallback({
  variant = 'poster',
  label,
  showLabel = false,
  compact = false,
  size = 'md',
  className = '',
  style,
}: MediaFallbackProps) {
  const bgGradient = DARK_GRADIENTS[hashIndex(label, DARK_GRADIENTS.length)];
  const isPerson = variant === 'person';
  const isBackdrop = variant === 'backdrop';
  const iconSize = size === 'sm' || compact ? 18 : size === 'lg' ? 42 : 28;
  const initials = isPerson && !compact ? getInitials(label) : '';

  const IconComponent = isPerson ? User : variant === 'tv' || variant === 'still' ? Tv : Film;

  return (
    <div
      className={`media-fallback ${variant} ${size} ${className}`.trim()}
      style={{ background: bgGradient, ...style }}
      aria-label={label || (isPerson ? 'Person image unavailable' : 'Media artwork unavailable')}
    >
      {!isBackdrop && (
        <div
          className="media-fallback-ring"
          style={{
            width: Math.round(iconSize * 1.9),
            height: Math.round(iconSize * 1.9),
          }}
        >
          {initials ? (
            <span
              className="media-fallback-initials"
              style={{ fontSize: Math.max(12, Math.round(iconSize * 0.68)) }}
            >
              {initials}
            </span>
          ) : (
            <IconComponent size={iconSize} strokeWidth={1.75} />
          )}
        </div>
      )}

      {showLabel && !isPerson && Boolean(label?.trim()) && (
        <span className="media-fallback-title" title={label || ''}>
          {label}
        </span>
      )}

      <style jsx>{`
        .media-fallback {
          width: 100%;
          height: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 10px;
          padding: 10px;
          position: relative;
          overflow: hidden;
          border: 1px solid rgba(255, 255, 255, 0.08);
          color: rgba(255, 255, 255, 0.72);
          box-sizing: border-box;
        }
        .media-fallback-ring {
          border-radius: 999px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(255, 255, 255, 0.06);
          border: 1px solid rgba(255, 255, 255, 0.11);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
          flex-shrink: 0;
        }
        .media-fallback-initials {
          font-weight: 700;
          letter-spacing: 0.06em;
          color: rgba(255, 255, 255, 0.85);
          user-select: none;
        }
        .media-fallback-title {
          font-size: 12px;
          font-weight: 600;
          line-height: 1.3;
          color: rgba(255, 255, 255, 0.8);
          text-align: center;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
          max-width: 100%;
        }
        :global([data-theme='light']) .media-fallback {
          border-color: rgba(15, 23, 42, 0.08);
        }
      `}</style>
    </div>
  );
}

export interface MediaImageProps {
  path?: string | null;
  imageSize?: string;
  alt?: string | null;
  variant?: MediaFallbackVariant;
  label?: string | null;
  showLabel?: boolean;
  compact?: boolean;
  fallbackSize?: 'sm' | 'md' | 'lg';
  className?: string;
  style?: React.CSSProperties;
  loading?: 'lazy' | 'eager';
  srcSet?: string;
  sizes?: string;
  decoding?: 'async' | 'sync' | 'auto';
  fetchPriority?: 'high' | 'low' | 'auto';
}

export function MediaImage({
  path,
  imageSize = 'w342',
  alt,
  variant = 'poster',
  label,
  showLabel = false,
  compact = false,
  fallbackSize = 'md',
  className = '',
  style,
  loading = 'lazy',
  srcSet,
  sizes,
  decoding,
  fetchPriority,
}: MediaImageProps) {
  const url = path ? getImageUrl(path, imageSize) : '';
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [url]);

  if (!url || isFallbackImageUrl(url) || failed) {
    return (
      <MediaFallback
        variant={variant}
        label={label ?? alt}
        showLabel={showLabel}
        compact={compact}
        size={fallbackSize}
        className={className}
        style={style}
      />
    );
  }

  return (
    <img
      src={url}
      srcSet={srcSet}
      sizes={sizes}
      alt={alt || ''}
      className={className}
      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block', ...style }}
      loading={loading}
      decoding={decoding}
      fetchPriority={fetchPriority}
      onError={() => setFailed(true)}
    />
  );
}
