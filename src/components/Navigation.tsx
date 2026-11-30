"use client";

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useAuth } from '@/context/AuthContext';
import { 
  Compass, Search, Bookmark, Sparkles, Settings,
  ChevronLeft, ChevronRight, Sun, Moon, Monitor, BarChart3, Cloud, Download, HardDriveDownload
} from 'lucide-react';
import { isTauriApp } from '@/utils/tauriUpdater';
import { getTorrentDownloads, hasExtensionMarker } from '@/utils/torrentManager';

interface NavItem {
  name: string;
  href: string;
  icon: React.ComponentType<any>;
  badge?: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

export default function Navigation() {
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const { user, isSyncing } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isVisible, setIsVisible] = useState(true);
  const [activeDownloadsCount, setActiveDownloadsCount] = useState(0);
  const lastScrollY = useRef(0);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    let active = true;

    const refreshDownloadBadge = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (isTauriApp() || hasExtensionMarker()) {
        try {
          const snap = await getTorrentDownloads();
          if (active) setActiveDownloadsCount(snap.ready ? snap.active_count : 0);
        } catch {
          if (active) setActiveDownloadsCount(0);
        }
      } else if (active) {
        setActiveDownloadsCount(0);
      }
    };

    refreshDownloadBadge();
    const handleTorrentChange = () => {
      void refreshDownloadBadge();
    };
    window.addEventListener('watcher_torrents_changed', handleTorrentChange);
    window.addEventListener('watcher_extension_ready', handleTorrentChange);
    const interval = window.setInterval(() => {
      if (isTauriApp() || hasExtensionMarker()) {
        void refreshDownloadBadge();
      }
    }, 3500);

    return () => {
      active = false;
      window.removeEventListener('watcher_torrents_changed', handleTorrentChange);
      window.removeEventListener('watcher_extension_ready', handleTorrentChange);
      window.clearInterval(interval);
    };
  }, []);

  // Listen to scroll for mobile bottom dock hiding/revealing
  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      const diff = currentScrollY - lastScrollY.current;

      if (Math.abs(diff) < 6) return;

      if (currentScrollY <= 40) {
        setIsVisible(true);
      } else if (diff > 0 && currentScrollY > 70) {
        setIsVisible(false);
      } else if (diff < 0) {
        setIsVisible(true);
      }

      lastScrollY.current = currentScrollY;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    setIsVisible(true);
    lastScrollY.current = typeof window !== 'undefined' ? window.scrollY : 0;
  }, [pathname]);

  if (pathname === '/player') return null;

  const navGroups: NavGroup[] = [
    {
      label: 'DISCOVER',
      items: [
        { name: 'Explore', href: '/', icon: Compass },
        { name: 'Search', href: '/search', icon: Search },
        { name: 'Watchlist', href: '/watchlist', icon: Bookmark },
      ],
    },
    {
      label: 'EXPERIENCE',
      items: [
        { name: 'AI Companion', href: '/ai-search', icon: Sparkles, badge: 'AI' },
        { name: 'Stats', href: '/stats', icon: BarChart3 },
      ],
    },
    {
      label: 'SYSTEM',
      items: [
        {
          name: 'Downloads',
          href: '/downloads',
          icon: HardDriveDownload,
          badge: activeDownloadsCount > 0 ? String(activeDownloadsCount) : undefined,
        },
        { name: 'Settings', href: '/settings', icon: Settings },
        { name: 'Get App', href: '/download', icon: Download },
      ],
    },
  ];

  const mobileNavItems: NavItem[] = [
    { name: 'Explore', href: '/', icon: Compass },
    { name: 'Search', href: '/search', icon: Search },
    { name: 'Watchlist', href: '/watchlist', icon: Bookmark },
    { name: 'Downloads', href: '/downloads', icon: HardDriveDownload },
    { name: 'AI', href: '/ai-search', icon: Sparkles },
    { name: 'Settings', href: '/settings', icon: Settings },
  ];

  const isActive = (path: string) => {
    if (path === '/' && pathname === '/') return true;
    if (path !== '/' && pathname?.startsWith(path)) return true;
    return false;
  };

  const cycleTheme = () => {
    if (theme === 'system') setTheme('dark');
    else if (theme === 'dark') setTheme('light');
    else setTheme('system');
  };

  const getThemeIcon = () => {
    if (!mounted) return <Monitor size={17} />;
    if (theme === 'system') return <Monitor size={17} />;
    if (theme === 'dark') return <Moon size={17} />;
    return <Sun size={17} />;
  };

  const getThemeLabel = () => {
    if (!mounted) return 'System';
    if (theme === 'system') return 'System';
    if (theme === 'dark') return 'Dark';
    return 'Light';
  };

  return (
    <>
      {/* ===== Desktop Docked Sidebar ===== */}
      <aside
        className={`desktop-sidebar ${collapsed ? 'collapsed' : ''}`}
        style={{
          backdropFilter: 'blur(32px) saturate(180%)',
          WebkitBackdropFilter: 'blur(32px) saturate(180%)',
        }}
      >
        {/* Brand Area */}
        <div className="sidebar-brand-wrapper">
          <Link href="/" className="sidebar-brand" title="Watcher Home">
            <div className="brand-emblem">
              <svg className="watcher-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
                <path
                  d="M3.5 16s4.55-7.5 12.5-7.5 12.5 7.5 12.5 7.5-4.55 7.5-12.5 7.5S3.5 16 3.5 16Z"
                  stroke="currentColor"
                  strokeWidth="1.7"
                />
                <circle cx="16" cy="16" r="4.3" fill="currentColor" />
                <circle cx="16" cy="16" r="1.5" fill="var(--sidebar-bg, #121216)" />
              </svg>
            </div>
            {!collapsed && (
              <div className="brand-text-block">
                <span className="brand-name">WATCHER</span>
                <span className="brand-tag">FILM LIBRARY</span>
              </div>
            )}
          </Link>
        </div>

        {/* Categorized Navigation Groups */}
        <nav className="sidebar-nav-scroll">
          {navGroups.map((group) => (
            <div key={group.label} className="nav-group-section">
              {!collapsed && <span className="nav-group-title">{group.label}</span>}
              <div className="nav-group-items">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.href);
                  return (
                    <Link
                      key={item.name}
                      href={item.href}
                      className={`nav-item-btn ${active ? 'active' : ''}`}
                      title={collapsed ? item.name : undefined}
                    >
                      <div className="nav-icon-container">
                        <Icon size={18} className="nav-item-icon" />
                      </div>
                      {!collapsed && (
                        <>
                          <span className="nav-item-label">{item.name}</span>
                          {item.badge && <span className="nav-badge-pill">{item.badge}</span>}
                        </>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer with User Card & System Controls */}
        <div className="sidebar-footer">
          {/* Cloud Sync / Profile Card */}
          {user ? (
            <Link
              href="/settings"
              className="user-profile-tile"
              title={collapsed ? `${user.name} (Cloud Connected)` : undefined}
            >
              <div className="avatar-wrapper">
                {user.picture ? (
                  <img src={user.picture} alt={user.name} className="user-avatar-img" />
                ) : (
                  <div className="user-avatar-initial">{user.name.charAt(0).toUpperCase()}</div>
                )}
                <span className={`status-indicator ${isSyncing ? 'syncing' : 'active'}`} />
              </div>
              {!collapsed && (
                <div className="user-info-text">
                  <span className="user-display-name">{user.name}</span>
                  <span className="user-sync-label">{isSyncing ? 'Syncing...' : 'Cloud Synced'}</span>
                </div>
              )}
            </Link>
          ) : (
            <Link
              href="/settings"
              className="cloud-sync-tile"
              title={collapsed ? "Cloud Sync (Optional)" : undefined}
            >
              <div className="sync-icon-box">
                <Cloud size={17} style={{ color: '#00B4D8' }} />
              </div>
              {!collapsed && (
                <div className="sync-text-box">
                  <span className="sync-title">Cloud Sync</span>
                  <span className="sync-sub">Backup library</span>
                </div>
              )}
            </Link>
          )}

          {/* Quick Action Buttons */}
          <div className="sidebar-bottom-actions">
            <button
              className="action-icon-btn"
              onClick={cycleTheme}
              title={`Theme: ${getThemeLabel()}`}
              aria-label="Toggle theme"
            >
              {getThemeIcon()}
              {!collapsed && <span className="btn-label-text">{getThemeLabel()}</span>}
            </button>

            <button
              className="action-icon-btn collapse-btn"
              onClick={() => setCollapsed(!collapsed)}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label="Toggle sidebar width"
            >
              {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
              {!collapsed && <span className="btn-label-text">Collapse</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* ===== Phone: Floating Bottom Dock Tab Bar (Android-like) ===== */}
      <nav
        className={`mobile-bottom-dock ${!isVisible ? 'hidden' : ''}`}
        style={{
          backdropFilter: 'blur(32px) saturate(180%)',
          WebkitBackdropFilter: 'blur(32px) saturate(180%)',
        }}
      >
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.name}
              href={item.href}
              className={`dock-tab-btn ${active ? 'active' : ''}`}
              title={item.name}
            >
              <div className="dock-icon-wrapper">
                <Icon size={21} className="dock-icon" />
              </div>
              <span className="dock-label">{item.name}</span>
            </Link>
          );
        })}
      </nav>

      <style jsx global>{`
        /* ===== Desktop Floating Sidebar ===== */
        .desktop-sidebar {
          position: fixed;
          top: 14px;
          left: 14px;
          bottom: 14px;
          width: var(--sidebar-width);
          border-radius: 18px;
          display: flex;
          flex-direction: column;
          z-index: 100;
          box-sizing: border-box;
          padding: 16px 10px 14px 10px;
          border: 1px solid var(--sidebar-border);
          background: rgba(14, 14, 18, 0.85);
          backdrop-filter: blur(28px) saturate(180%);
          -webkit-backdrop-filter: blur(28px) saturate(180%);
          box-shadow: 0 12px 36px -4px rgba(0, 0, 0, 0.55), 0 4px 14px rgba(0, 0, 0, 0.35);
          transition: width 0.3s cubic-bezier(0.25, 0.8, 0.25, 1),
                      padding 0.3s cubic-bezier(0.25, 0.8, 0.25, 1);
          overflow: hidden;
        }

        [data-theme="light"] .desktop-sidebar,
        :global([data-theme="light"]) .desktop-sidebar {
          background: rgba(255, 255, 255, 0.92);
          border: 1px solid rgba(0, 0, 0, 0.08);
          box-shadow: 0 12px 36px -4px rgba(0, 0, 0, 0.12), 0 2px 10px rgba(0, 0, 0, 0.05);
        }

        .desktop-sidebar.collapsed {
          width: var(--sidebar-collapsed-width);
          padding: 16px 8px 14px 8px;
        }

        /* Brand Area */
        .sidebar-brand-wrapper {
          padding: 4px 6px 18px 6px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.07);
          margin-bottom: 14px;
        }

        [data-theme="light"] .sidebar-brand-wrapper {
          border-bottom-color: rgba(0, 0, 0, 0.06);
        }

        .sidebar-brand {
          display: flex;
          align-items: center;
          gap: 10px;
          text-decoration: none;
          color: inherit;
          min-height: 38px;
        }

        .brand-emblem {
          width: 38px;
          height: 38px;
          border-radius: 13px;
          background: linear-gradient(145deg, rgba(229, 9, 20, 0.2), rgba(229, 9, 20, 0.055));
          border: 1px solid rgba(229, 9, 20, 0.3);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          box-shadow: 0 5px 16px rgba(229, 9, 20, 0.16);
          transition: transform 180ms ease, border-color 180ms ease, box-shadow 180ms ease;
        }

        .sidebar-brand:hover .brand-emblem {
          transform: translateY(-1px);
          border-color: var(--primary);
          box-shadow: 0 8px 20px rgba(229, 9, 20, 0.24);
        }

        .watcher-mark {
          width: 23px;
          height: 23px;
          color: var(--primary);
          filter: drop-shadow(0 0 6px var(--primary-glow));
        }

        .brand-text-block {
          display: flex;
          flex-direction: column;
          line-height: 1.1;
          overflow: hidden;
          white-space: nowrap;
        }

        .brand-name {
          font-size: 16.5px;
          font-weight: 800;
          letter-spacing: 1.75px;
          background: linear-gradient(135deg, var(--foreground) 0%, var(--foreground-muted) 100%);
          -webkit-background-clip: text;
          -webkit-text-fill-color: transparent;
        }

        .brand-tag {
          margin-top: 3px;
          font-size: 8px;
          font-weight: 700;
          letter-spacing: 1.25px;
          color: var(--primary);
          opacity: 0.9;
        }

        /* Nav Scrollable Area */
        .sidebar-nav-scroll {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 14px;
          overflow-y: auto;
          overflow-x: hidden;
          scrollbar-width: none;
        }

        .sidebar-nav-scroll::-webkit-scrollbar {
          display: none;
        }

        .nav-group-section {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .nav-group-title {
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 0.8px;
          color: var(--foreground-muted);
          opacity: 0.65;
          padding: 4px 10px 4px 10px;
          user-select: none;
        }

        .nav-group-items {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .nav-item-btn {
          position: relative;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 9px 12px;
          border-radius: 12px;
          color: var(--foreground-muted);
          font-size: 13.5px;
          font-weight: 600;
          text-decoration: none;
          transition: all 0.2s cubic-bezier(0.25, 0.8, 0.25, 1);
          border: 1px solid transparent;
        }

        .desktop-sidebar.collapsed .nav-item-btn {
          justify-content: center;
          padding: 10px 0;
        }

        .nav-item-btn:hover {
          color: var(--foreground);
          background: var(--sidebar-hover);
        }

        .nav-item-btn.active {
          color: #ffffff;
          background: linear-gradient(135deg, rgba(229, 9, 20, 0.16) 0%, rgba(229, 9, 20, 0.08) 100%);
          border-color: rgba(229, 9, 20, 0.28);
          font-weight: 700;
          box-shadow: 0 4px 14px rgba(229, 9, 20, 0.16);
        }

        [data-theme="light"] .nav-item-btn,
        :global([data-theme="light"]) .nav-item-btn {
          color: #4b5563;
        }

        [data-theme="light"] .nav-item-btn:hover,
        :global([data-theme="light"]) .nav-item-btn:hover {
          color: #111827;
          background: rgba(0, 0, 0, 0.04);
        }

        [data-theme="light"] .nav-item-btn.active,
        :global([data-theme="light"]) .nav-item-btn.active {
          color: var(--primary);
          background: rgba(229, 9, 20, 0.08);
          border-color: rgba(229, 9, 20, 0.22);
        }

        .nav-icon-container {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .nav-item-btn.active .nav-item-icon {
          color: var(--primary);
          filter: drop-shadow(0 0 6px var(--primary-glow));
        }

        .nav-item-label {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          flex: 1;
        }

        .nav-badge-pill {
          font-size: 9.5px;
          font-weight: 800;
          padding: 2px 6px;
          border-radius: 6px;
          background: linear-gradient(135deg, rgba(138, 43, 226, 0.3) 0%, rgba(229, 9, 20, 0.3) 100%);
          border: 1px solid rgba(138, 43, 226, 0.45);
          color: #d8b4fe;
          letter-spacing: 0.5px;
        }

        [data-theme="light"] .nav-badge-pill,
        :global([data-theme="light"]) .nav-badge-pill {
          background: rgba(124, 58, 237, 0.12);
          border-color: rgba(124, 58, 237, 0.25);
          color: #7c3aed;
        }

        /* Sidebar Footer */
        .sidebar-footer {
          display: flex;
          flex-direction: column;
          gap: 8px;
          padding-top: 12px;
          border-top: 1px solid rgba(255, 255, 255, 0.07);
          margin-top: 6px;
        }

        [data-theme="light"] .sidebar-footer {
          border-top-color: rgba(0, 0, 0, 0.06);
        }

        .user-profile-tile {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 10px;
          border-radius: 12px;
          background: var(--input-bg);
          border: 1px solid var(--card-border);
          text-decoration: none;
          color: inherit;
          transition: var(--transition-fast);
        }

        .desktop-sidebar.collapsed .user-profile-tile {
          justify-content: center;
          padding: 8px 0;
        }

        .user-profile-tile:hover {
          background: var(--sidebar-hover);
          border-color: var(--card-hover-border);
        }

        .avatar-wrapper {
          position: relative;
          width: 28px;
          height: 28px;
          flex-shrink: 0;
        }

        .user-avatar-img {
          width: 28px;
          height: 28px;
          border-radius: 50%;
          object-fit: cover;
        }

        .user-avatar-initial {
          width: 28px;
          height: 28px;
          border-radius: 50%;
          background: var(--primary);
          color: #ffffff;
          font-size: 12px;
          font-weight: 800;
          display: flex;
          align-items: center;
          justify-content: center;
        }

        .status-indicator {
          position: absolute;
          bottom: -1px;
          right: -1px;
          width: 8px;
          height: 8px;
          border-radius: 50%;
          border: 1.5px solid var(--card-bg);
        }

        .status-indicator.active {
          background: #30D158;
          box-shadow: 0 0 5px #30D158;
        }

        .status-indicator.syncing {
          background: #FFD60A;
          box-shadow: 0 0 5px #FFD60A;
          animation: navSyncPulse 1s infinite;
        }

        .user-info-text {
          display: flex;
          flex-direction: column;
          line-height: 1.2;
          overflow: hidden;
          white-space: nowrap;
        }

        .user-display-name {
          font-size: 13px;
          font-weight: 700;
          color: var(--foreground);
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .user-sync-label {
          font-size: 10px;
          color: var(--foreground-muted);
        }

        .cloud-sync-tile {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 8px 10px;
          border-radius: 12px;
          background: rgba(0, 180, 216, 0.08);
          border: 1px dashed rgba(0, 180, 216, 0.35);
          text-decoration: none;
          color: inherit;
          transition: var(--transition-fast);
        }

        .desktop-sidebar.collapsed .cloud-sync-tile {
          justify-content: center;
          padding: 8px 0;
        }

        .cloud-sync-tile:hover {
          background: rgba(0, 180, 216, 0.16);
          border-color: rgba(0, 180, 216, 0.6);
        }

        .sync-icon-box {
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .sync-text-box {
          display: flex;
          flex-direction: column;
          line-height: 1.2;
          overflow: hidden;
          white-space: nowrap;
        }

        .sync-title {
          font-size: 12.5px;
          font-weight: 700;
          color: #00B4D8;
        }

        .sync-sub {
          font-size: 9.5px;
          color: var(--foreground-muted);
        }

        .sidebar-bottom-actions {
          display: flex;
          gap: 6px;
        }

        .desktop-sidebar.collapsed .sidebar-bottom-actions {
          flex-direction: column;
        }

        .action-icon-btn {
          flex: 1;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          padding: 7px 10px;
          border-radius: 10px;
          background: var(--input-bg);
          border: 1px solid var(--card-border);
          color: var(--foreground-muted);
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
          transition: var(--transition-fast);
        }

        .action-icon-btn:hover {
          background: var(--sidebar-hover);
          color: var(--foreground);
          border-color: var(--card-hover-border);
        }

        .btn-label-text {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        /* ===== Mobile Bottom Dock (Android-style) ===== */
        .mobile-bottom-dock {
          display: none;
        }

        /* ===== Responsive Breakpoints ===== */
        @media (max-width: 768px) {
          .desktop-sidebar {
            display: none !important;
          }

          .mobile-bottom-dock {
            position: fixed;
            bottom: 0;
            left: 0;
            right: 0;
            width: 100%;
            height: calc(56px + env(safe-area-inset-bottom, 0px));
            padding-bottom: env(safe-area-inset-bottom, 0px);
            border-radius: 0;
            display: flex;
            align-items: center;
            justify-content: space-around;
            padding-left: 8px;
            padding-right: 8px;
            z-index: 1000;
            box-sizing: border-box;
            backdrop-filter: blur(28px) saturate(190%);
            -webkit-backdrop-filter: blur(28px) saturate(190%);
            border: none;
            border-top: 1px solid var(--sidebar-border);
            background: rgba(14, 14, 18, 0.85);
            box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.35);
            transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), 
                        opacity 0.25s ease;
          }

          [data-theme="light"] .mobile-bottom-dock,
          :global([data-theme="light"]) .mobile-bottom-dock {
            background: rgba(255, 255, 255, 0.9);
            border-top: 1px solid rgba(0, 0, 0, 0.08);
            box-shadow: 0 -4px 20px rgba(0, 0, 0, 0.06);
          }

          .mobile-bottom-dock.hidden {
            transform: translateY(100%);
            opacity: 0;
            pointer-events: none;
          }

          .dock-tab-btn {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 2px;
            color: var(--foreground-muted);
            text-decoration: none;
            padding: 6px 12px;
            border-radius: 20px;
            transition: var(--transition-fast);
            min-width: 52px;
          }

          .dock-icon-wrapper {
            position: relative;
            display: flex;
            align-items: center;
            justify-content: center;
          }

          .dock-tab-btn.active {
            color: var(--primary);
          }

          .dock-tab-btn.active .dock-icon {
            color: var(--primary);
            filter: drop-shadow(0 0 8px var(--primary-glow));
          }

          .dock-label {
            font-size: 10px;
            font-weight: 600;
            letter-spacing: -0.2px;
          }

          .dock-tab-btn.active .dock-label {
            color: var(--foreground);
            font-weight: 700;
          }
        }

        /* ===== Ambient Themed Overrides (Detail & Cast Pages) ===== */
        :root[style*="--page-ambient-bg"] .desktop-sidebar,
        :root[data-theme="light"][style*="--page-ambient-bg"] .desktop-sidebar,
        html.is-ambient-page .desktop-sidebar,
        html[data-theme="light"].is-ambient-page .desktop-sidebar,
        body.is-ambient-page .desktop-sidebar,
        :global(html.is-ambient-page) .desktop-sidebar,
        :global(html[data-theme="light"].is-ambient-page) .desktop-sidebar,
        :global(:root[style*="--page-ambient-bg"]) .desktop-sidebar,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .desktop-sidebar {
          background: color-mix(in srgb, var(--page-ambient-bg) 88%, rgba(12, 12, 16, 0.94)) !important;
          border-color: color-mix(in srgb, var(--page-ambient-accent, #ffffff) 25%, rgba(255, 255, 255, 0.12)) !important;
          box-shadow: 0 12px 40px -4px rgba(0, 0, 0, 0.55), 0 4px 14px rgba(0, 0, 0, 0.35) !important;
          color-scheme: dark !important;
        }

        :root[style*="--page-ambient-bg"] .mobile-bottom-dock,
        :root[data-theme="light"][style*="--page-ambient-bg"] .mobile-bottom-dock,
        html.is-ambient-page .mobile-bottom-dock,
        html[data-theme="light"].is-ambient-page .mobile-bottom-dock,
        body.is-ambient-page .mobile-bottom-dock,
        :global(html.is-ambient-page) .mobile-bottom-dock,
        :global(html[data-theme="light"].is-ambient-page) .mobile-bottom-dock,
        :global(:root[style*="--page-ambient-bg"]) .mobile-bottom-dock,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .mobile-bottom-dock {
          background: color-mix(in srgb, var(--page-ambient-bg) 90%, rgba(12, 12, 16, 0.96)) !important;
          border-top: 1px solid color-mix(in srgb, var(--page-ambient-accent, #ffffff) 25%, rgba(255, 255, 255, 0.14)) !important;
          box-shadow: 0 -4px 24px rgba(0, 0, 0, 0.4) !important;
          color-scheme: dark !important;
        }

        :root[style*="--page-ambient-bg"] .dock-tab-btn,
        :root[data-theme="light"][style*="--page-ambient-bg"] .dock-tab-btn,
        html.is-ambient-page .dock-tab-btn,
        html[data-theme="light"].is-ambient-page .dock-tab-btn,
        body.is-ambient-page .dock-tab-btn,
        :global(html.is-ambient-page) .dock-tab-btn,
        :global(html[data-theme="light"].is-ambient-page) .dock-tab-btn {
          color: rgba(255, 255, 255, 0.65) !important;
        }

        :root[style*="--page-ambient-bg"] .dock-tab-btn.active,
        :root[data-theme="light"][style*="--page-ambient-bg"] .dock-tab-btn.active,
        html.is-ambient-page .dock-tab-btn.active,
        html[data-theme="light"].is-ambient-page .dock-tab-btn.active,
        body.is-ambient-page .dock-tab-btn.active,
        :global(html.is-ambient-page) .dock-tab-btn.active,
        :global(html[data-theme="light"].is-ambient-page) .dock-tab-btn.active {
          color: var(--page-ambient-accent, var(--primary)) !important;
        }

        :root[style*="--page-ambient-bg"] .dock-tab-btn.active .dock-icon,
        :root[data-theme="light"][style*="--page-ambient-bg"] .dock-tab-btn.active .dock-icon,
        html.is-ambient-page .dock-tab-btn.active .dock-icon,
        html[data-theme="light"].is-ambient-page .dock-tab-btn.active .dock-icon,
        body.is-ambient-page .dock-tab-btn.active .dock-icon,
        :global(html.is-ambient-page) .dock-tab-btn.active .dock-icon,
        :global(html[data-theme="light"].is-ambient-page) .dock-tab-btn.active .dock-icon {
          color: var(--page-ambient-accent, var(--primary)) !important;
          filter: drop-shadow(0 0 10px var(--page-ambient-accent, var(--primary-glow))) !important;
        }

        :root[style*="--page-ambient-bg"] .dock-tab-btn.active .dock-label,
        :root[data-theme="light"][style*="--page-ambient-bg"] .dock-tab-btn.active .dock-label,
        html.is-ambient-page .dock-tab-btn.active .dock-label,
        html[data-theme="light"].is-ambient-page .dock-tab-btn.active .dock-label,
        body.is-ambient-page .dock-tab-btn.active .dock-label,
        :global(html.is-ambient-page) .dock-tab-btn.active .dock-label,
        :global(html[data-theme="light"].is-ambient-page) .dock-tab-btn.active .dock-label {
          color: #ffffff !important;
          font-weight: 700 !important;
        }

        :root[style*="--page-ambient-bg"] .brand-name,
        :root[data-theme="light"][style*="--page-ambient-bg"] .brand-name,
        html.is-ambient-page .brand-name,
        html[data-theme="light"].is-ambient-page .brand-name,
        body.is-ambient-page .brand-name,
        :global(html.is-ambient-page) .brand-name,
        :global(html[data-theme="light"].is-ambient-page) .brand-name,
        :global(:root[style*="--page-ambient-bg"]) .brand-name,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .brand-name {
          background: linear-gradient(135deg, #ffffff 0%, rgba(255, 255, 255, 0.85) 100%) !important;
          -webkit-background-clip: text !important;
          -webkit-text-fill-color: transparent !important;
          color: #ffffff !important;
        }

        :root[style*="--page-ambient-bg"] .brand-tag,
        :root[data-theme="light"][style*="--page-ambient-bg"] .brand-tag,
        html.is-ambient-page .brand-tag,
        html[data-theme="light"].is-ambient-page .brand-tag,
        body.is-ambient-page .brand-tag,
        :global(html.is-ambient-page) .brand-tag,
        :global(html[data-theme="light"].is-ambient-page) .brand-tag {
          color: var(--page-ambient-accent, var(--primary)) !important;
        }

        :root[style*="--page-ambient-bg"] .sidebar-brand-wrapper,
        :root[style*="--page-ambient-bg"] .sidebar-footer,
        :root[data-theme="light"][style*="--page-ambient-bg"] .sidebar-brand-wrapper,
        :root[data-theme="light"][style*="--page-ambient-bg"] .sidebar-footer,
        html.is-ambient-page .sidebar-brand-wrapper,
        html.is-ambient-page .sidebar-footer,
        html[data-theme="light"].is-ambient-page .sidebar-brand-wrapper,
        html[data-theme="light"].is-ambient-page .sidebar-footer,
        body.is-ambient-page .sidebar-brand-wrapper,
        body.is-ambient-page .sidebar-footer,
        :global(html.is-ambient-page) .sidebar-brand-wrapper,
        :global(html.is-ambient-page) .sidebar-footer {
          border-color: rgba(255, 255, 255, 0.1) !important;
        }

        :root[style*="--page-ambient-bg"] .nav-group-title,
        :root[data-theme="light"][style*="--page-ambient-bg"] .nav-group-title,
        html.is-ambient-page .nav-group-title,
        html[data-theme="light"].is-ambient-page .nav-group-title,
        body.is-ambient-page .nav-group-title,
        :global(html.is-ambient-page) .nav-group-title,
        :global(html[data-theme="light"].is-ambient-page) .nav-group-title,
        :global(:root[style*="--page-ambient-bg"]) .nav-group-title,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .nav-group-title {
          color: rgba(255, 255, 255, 0.55) !important;
        }

        :root[style*="--page-ambient-bg"] .nav-item-btn,
        :root[data-theme="light"][style*="--page-ambient-bg"] .nav-item-btn,
        html.is-ambient-page .nav-item-btn,
        html[data-theme="light"].is-ambient-page .nav-item-btn,
        body.is-ambient-page .nav-item-btn,
        :global(html.is-ambient-page) .nav-item-btn,
        :global(html[data-theme="light"].is-ambient-page) .nav-item-btn,
        :global(:root[style*="--page-ambient-bg"]) .nav-item-btn,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .nav-item-btn {
          color: rgba(255, 255, 255, 0.82) !important;
          background: transparent !important;
          border-color: transparent !important;
        }

        :root[style*="--page-ambient-bg"] .nav-item-btn:hover,
        :root[data-theme="light"][style*="--page-ambient-bg"] .nav-item-btn:hover,
        html.is-ambient-page .nav-item-btn:hover,
        html[data-theme="light"].is-ambient-page .nav-item-btn:hover,
        body.is-ambient-page .nav-item-btn:hover,
        :global(html.is-ambient-page) .nav-item-btn:hover,
        :global(html[data-theme="light"].is-ambient-page) .nav-item-btn:hover,
        :global(:root[style*="--page-ambient-bg"]) .nav-item-btn:hover,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .nav-item-btn:hover {
          color: #ffffff !important;
          background: rgba(255, 255, 255, 0.1) !important;
        }

        :root[style*="--page-ambient-bg"] .nav-item-btn .nav-item-icon,
        :root[data-theme="light"][style*="--page-ambient-bg"] .nav-item-btn .nav-item-icon,
        html.is-ambient-page .nav-item-btn .nav-item-icon,
        html[data-theme="light"].is-ambient-page .nav-item-btn .nav-item-icon,
        body.is-ambient-page .nav-item-btn .nav-item-icon,
        :global(html.is-ambient-page) .nav-item-btn .nav-item-icon,
        :global(html[data-theme="light"].is-ambient-page) .nav-item-btn .nav-item-icon,
        :global(:root[style*="--page-ambient-bg"]) .nav-item-btn .nav-item-icon,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .nav-item-btn .nav-item-icon {
          color: rgba(255, 255, 255, 0.75) !important;
        }

        :root[style*="--page-ambient-bg"] .nav-item-btn:hover .nav-item-icon,
        :root[data-theme="light"][style*="--page-ambient-bg"] .nav-item-btn:hover .nav-item-icon,
        html.is-ambient-page .nav-item-btn:hover .nav-item-icon,
        html[data-theme="light"].is-ambient-page .nav-item-btn:hover .nav-item-icon,
        body.is-ambient-page .nav-item-btn:hover .nav-item-icon,
        :global(html.is-ambient-page) .nav-item-btn:hover .nav-item-icon,
        :global(html[data-theme="light"].is-ambient-page) .nav-item-btn:hover .nav-item-icon,
        :global(:root[style*="--page-ambient-bg"]) .nav-item-btn:hover .nav-item-icon,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .nav-item-btn:hover .nav-item-icon {
          color: #ffffff !important;
        }

        :root[style*="--page-ambient-bg"] .nav-item-btn.active,
        :root[data-theme="light"][style*="--page-ambient-bg"] .nav-item-btn.active,
        html.is-ambient-page .nav-item-btn.active,
        html[data-theme="light"].is-ambient-page .nav-item-btn.active,
        body.is-ambient-page .nav-item-btn.active,
        :global(html.is-ambient-page) .nav-item-btn.active,
        :global(html[data-theme="light"].is-ambient-page) .nav-item-btn.active,
        :global(:root[style*="--page-ambient-bg"]) .nav-item-btn.active,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .nav-item-btn.active {
          background: color-mix(in srgb, var(--page-ambient-accent, var(--primary)) 24%, rgba(255, 255, 255, 0.08)) !important;
          border-color: color-mix(in srgb, var(--page-ambient-accent, var(--primary)) 45%, rgba(255, 255, 255, 0.2)) !important;
          color: #ffffff !important;
          font-weight: 700 !important;
        }

        :root[style*="--page-ambient-bg"] .nav-item-btn.active .nav-item-icon,
        :root[data-theme="light"][style*="--page-ambient-bg"] .nav-item-btn.active .nav-item-icon,
        html.is-ambient-page .nav-item-btn.active .nav-item-icon,
        html[data-theme="light"].is-ambient-page .nav-item-btn.active .nav-item-icon,
        body.is-ambient-page .nav-item-btn.active .nav-item-icon,
        :global(html.is-ambient-page) .nav-item-btn.active .nav-item-icon,
        :global(html[data-theme="light"].is-ambient-page) .nav-item-btn.active .nav-item-icon,
        :global(:root[style*="--page-ambient-bg"]) .nav-item-btn.active .nav-item-icon,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .nav-item-btn.active .nav-item-icon {
          color: var(--page-ambient-accent, var(--primary)) !important;
        }

        :root[style*="--page-ambient-bg"] .nav-badge-pill,
        :root[data-theme="light"][style*="--page-ambient-bg"] .nav-badge-pill,
        html.is-ambient-page .nav-badge-pill,
        html[data-theme="light"].is-ambient-page .nav-badge-pill,
        body.is-ambient-page .nav-badge-pill,
        :global(html.is-ambient-page) .nav-badge-pill,
        :global(html[data-theme="light"].is-ambient-page) .nav-badge-pill {
          background: rgba(168, 85, 247, 0.25) !important;
          border-color: rgba(168, 85, 247, 0.45) !important;
          color: #d8b4fe !important;
        }

        :root[style*="--page-ambient-bg"] .action-icon-btn,
        :root[data-theme="light"][style*="--page-ambient-bg"] .action-icon-btn,
        html.is-ambient-page .action-icon-btn,
        html[data-theme="light"].is-ambient-page .action-icon-btn,
        body.is-ambient-page .action-icon-btn,
        :global(html.is-ambient-page) .action-icon-btn,
        :global(html[data-theme="light"].is-ambient-page) .action-icon-btn,
        :global(:root[style*="--page-ambient-bg"]) .action-icon-btn,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .action-icon-btn {
          background: rgba(255, 255, 255, 0.08) !important;
          border: 1px solid rgba(255, 255, 255, 0.15) !important;
          color: rgba(255, 255, 255, 0.9) !important;
        }

        :root[style*="--page-ambient-bg"] .action-icon-btn:hover,
        :root[data-theme="light"][style*="--page-ambient-bg"] .action-icon-btn:hover,
        html.is-ambient-page .action-icon-btn:hover,
        html[data-theme="light"].is-ambient-page .action-icon-btn:hover,
        body.is-ambient-page .action-icon-btn:hover,
        :global(html.is-ambient-page) .action-icon-btn:hover,
        :global(html[data-theme="light"].is-ambient-page) .action-icon-btn:hover,
        :global(:root[style*="--page-ambient-bg"]) .action-icon-btn:hover,
        :global(:root[data-theme="light"][style*="--page-ambient-bg"]) .action-icon-btn:hover {
          background: rgba(255, 255, 255, 0.16) !important;
          border-color: rgba(255, 255, 255, 0.28) !important;
          color: #ffffff !important;
        }

        :root[style*="--page-ambient-bg"] .user-profile-tile,
        html.is-ambient-page .user-profile-tile,
        body.is-ambient-page .user-profile-tile {
          background: rgba(255, 255, 255, 0.08) !important;
          border: 1px solid rgba(255, 255, 255, 0.14) !important;
          color: #ffffff !important;
        }

        :root[style*="--page-ambient-bg"] .user-display-name,
        html.is-ambient-page .user-display-name,
        body.is-ambient-page .user-display-name {
          color: #ffffff !important;
        }

        :root[style*="--page-ambient-bg"] .user-sync-label,
        html.is-ambient-page .user-sync-label,
        body.is-ambient-page .user-sync-label {
          color: rgba(255, 255, 255, 0.65) !important;
        }

        :root[style*="--page-ambient-bg"] .cloud-sync-tile,
        html.is-ambient-page .cloud-sync-tile,
        body.is-ambient-page .cloud-sync-tile {
          background: rgba(0, 180, 216, 0.12) !important;
          border: 1px dashed rgba(0, 180, 216, 0.4) !important;
        }

        :root[style*="--page-ambient-bg"] .sync-title,
        html.is-ambient-page .sync-title,
        body.is-ambient-page .sync-title {
          color: #22d3ee !important;
        }

        :root[style*="--page-ambient-bg"] .sync-sub,
        html.is-ambient-page .sync-sub,
        body.is-ambient-page .sync-sub {
          color: rgba(255, 255, 255, 0.65) !important;
        }

        .desktop-sidebar {
          background: var(--sidebar-bg);
          border-color: var(--sidebar-border);
          border-radius: 22px;
          box-shadow: 0 16px 48px -16px rgba(0, 0, 0, 0.62), 0 2px 8px rgba(0, 0, 0, 0.18);
          backdrop-filter: blur(32px) saturate(180%);
          -webkit-backdrop-filter: blur(32px) saturate(180%);
        }

        [data-theme="light"] .desktop-sidebar,
        :global([data-theme="light"]) .desktop-sidebar {
          background: var(--sidebar-bg);
          border-color: var(--sidebar-border);
          box-shadow: 0 16px 48px -16px rgba(20, 25, 40, 0.16), 0 2px 8px rgba(20, 25, 40, 0.05);
        }

        .sidebar-brand-wrapper {
          padding: 6px 6px 16px;
          margin-bottom: 20px;
        }

        .nav-group-section {
          gap: 7px;
        }

        .sidebar-nav-scroll {
          gap: 20px;
        }

        .nav-group-items {
          gap: 5px;
        }

        .nav-item-btn {
          min-height: 42px;
          border-radius: 12px;
          padding: 9px 11px;
        }

        .nav-item-btn.active {
          position: relative;
          border-color: transparent;
          background: color-mix(in srgb, var(--primary) 12%, transparent);
          box-shadow: none;
        }

        .nav-item-btn.active::before {
          position: absolute;
          left: -1px;
          top: 10px;
          bottom: 10px;
          width: 3px;
          border-radius: 0 3px 3px 0;
          background: var(--primary);
          content: "";
        }

        [data-theme="light"] .nav-item-btn.active,
        :global([data-theme="light"]) .nav-item-btn.active {
          color: var(--primary);
          background: color-mix(in srgb, var(--primary) 8%, transparent);
          border-color: transparent;
        }

        .sidebar-footer {
          gap: 12px;
          padding-top: 14px;
        }

        .cloud-sync-tile,
        .user-profile-tile {
          min-height: 46px;
          border-radius: 13px;
        }

        .action-icon-btn {
          min-height: 36px;
          border-radius: 11px;
        }

        @media (max-width: 768px) {
          .mobile-bottom-dock {
            left: 12px;
            right: 12px;
            bottom: calc(8px + env(safe-area-inset-bottom, 0px));
            width: auto;
            height: 64px;
            padding: 5px 6px;
            border: 1px solid var(--sidebar-border);
            border-radius: 20px;
            background: rgba(18, 18, 24, 0.76);
            box-shadow: 0 12px 36px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.07);
            backdrop-filter: blur(32px) saturate(180%);
            -webkit-backdrop-filter: blur(32px) saturate(180%);
          }

          [data-theme="light"] .mobile-bottom-dock,
          :global([data-theme="light"]) .mobile-bottom-dock {
            background: rgba(250, 250, 252, 0.78);
            border-color: rgba(0, 0, 0, 0.09);
            box-shadow: 0 12px 36px rgba(20, 25, 40, 0.13), inset 0 1px 0 rgba(255, 255, 255, 0.8);
          }

          .dock-tab-btn {
            flex: 1;
            min-width: 0;
            min-height: 50px;
            padding: 5px 2px;
            gap: 3px;
            border-radius: 14px;
          }

          .dock-tab-btn.active {
            background: color-mix(in srgb, var(--primary) 11%, transparent);
          }
        }
      `}</style>
    </>
  );
}
