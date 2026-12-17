"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";

const API_BASE = "https://watcher-api-rho.vercel.app";
const ADMIN_EMAIL = "anuanoopthoppilanu@gmail.com";
const TOKEN_KEY = "watcher_admin_jwt";
const EMAIL_KEY = "watcher_admin_email";

interface LogItem {
  requestId?: string;
  route?: string;
  method?: string;
  path?: string;
  status?: number;
  durationMs?: number;
  clientPlatform?: string;
  userEmail?: string | null;
  userRef?: string | null;
  ip?: string;
  device?: {
    platform?: string;
    name?: string;
    os?: string;
    appVersion?: string;
    userAgent?: string;
  };
  location?: {
    label?: string;
    timezone?: string;
  };
  meta?: Record<string, unknown>;
  createdAt?: string;
}

interface Summary {
  total24h?: number;
  errors24h?: number;
  uniqueDevices24h?: number;
  uniqueLocations24h?: number;
  topClients?: { client: string; count: number }[];
  topDevices?: { name: string; count: number }[];
  topLocations?: { label: string; count: number }[];
}

function fmtTime(iso?: string) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function AdminLogsPage() {
  const { user: appUser, token: appToken, isLoading: appAuthLoading } = useAuth();
  const [adminToken, setAdminToken] = useState<string>("");
  const [adminEmail, setAdminEmail] = useState<string>("");
  const [loginError, setLoginError] = useState<string>("");
  const [secretInput, setSecretInput] = useState<string>("");
  const [googleClientId, setGoogleClientId] = useState<string>("");
  const [gsiReady, setGsiReady] = useState<boolean>(false);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const appEmail = String(appUser?.email || "").trim().toLowerCase();
  const hasAppAdminSession = Boolean(appToken && appEmail === ADMIN_EMAIL);
  const token = hasAppAdminSession ? (appToken || "") : adminToken;
  const email = hasAppAdminSession ? (appUser?.email || ADMIN_EMAIL) : adminEmail;

  const [logs, setLogs] = useState<LogItem[]>([]);
  const [totalMatched, setTotalMatched] = useState<number>(0);
  const [summary, setSummary] = useState<Summary>({});
  const [queriedAt, setQueriedAt] = useState<string>("");
  const [dashStatus, setDashStatus] = useState<string>("");

  const [q, setQ] = useState<string>("");
  const [client, setClient] = useState<string>("");
  const [route, setRoute] = useState<string>("");
  const [hours, setHours] = useState<string>("24");
  const [limit, setLimit] = useState<string>("100");
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);

  useEffect(() => {
    try {
      const savedToken = window.sessionStorage.getItem(TOKEN_KEY) || "";
      const savedEmail = window.sessionStorage.getItem(EMAIL_KEY) || "";
      if (savedToken) {
        setAdminToken(savedToken);
        setAdminEmail(savedEmail);
      }
    } catch {}

    fetch(`${API_BASE}/api/admin/config`)
      .then((r) => r.json())
      .then((cfg) => {
        if (cfg?.googleClientId) setGoogleClientId(cfg.googleClientId);
      })
      .catch(() => {});
  }, []);

  const saveSession = (nextToken: string, nextEmail: string) => {
    setAdminToken(nextToken);
    setAdminEmail(nextEmail);
    try {
      window.sessionStorage.setItem(TOKEN_KEY, nextToken);
      window.sessionStorage.setItem(EMAIL_KEY, nextEmail);
    } catch {}
  };

  const clearSession = useCallback(() => {
    setAdminToken("");
    setAdminEmail("");
    try {
      window.sessionStorage.removeItem(TOKEN_KEY);
      window.sessionStorage.removeItem(EMAIL_KEY);
    } catch {}
  }, []);

  const handleGoogleCredential = useCallback(async (response: { credential?: string }) => {
    setLoginError("Verifying Google account...");
    try {
      const res = await fetch(`${API_BASE}/api/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: response.credential }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Login failed");
      setLoginError("");
      saveSession(data.token, data.email || "Admin");
    } catch (err: unknown) {
      setLoginError(err instanceof Error ? err.message : "Google login failed");
    }
  }, []);

  useEffect(() => {
    if (token || !gsiReady || !googleClientId || !googleBtnRef.current) return;
    const g = (window as unknown as { google?: { accounts?: { id?: { initialize: (c: unknown) => void; renderButton: (el: HTMLElement, o: unknown) => void } } } }).google;
    if (!g?.accounts?.id) return;
    g.accounts.id.initialize({
      client_id: googleClientId,
      callback: handleGoogleCredential,
    });
    googleBtnRef.current.innerHTML = "";
    g.accounts.id.renderButton(googleBtnRef.current, {
      theme: "filled_black",
      size: "large",
      width: 280,
    });
  }, [token, gsiReady, googleClientId, handleGoogleCredential]);

  const handleSecretSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!secretInput.trim()) return;
    setLoginError("Verifying...");
    try {
      const res = await fetch(`${API_BASE}/api/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret: secretInput.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Invalid secret");
      setSecretInput("");
      setLoginError("");
      saveSession(data.token, data.email || "Admin");
    } catch (err: unknown) {
      setLoginError(err instanceof Error ? err.message : "Login failed");
    }
  };

  const loadLogs = useCallback(async () => {
    if (!token) return;
    const params = new URLSearchParams({ hours, limit });
    if (client) params.set("client", client);
    if (route) params.set("route", route);
    if (q.trim()) params.set("q", q.trim());

    setDashStatus("Loading...");
    try {
      const res = await fetch(`${API_BASE}/api/admin/logs?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        clearSession();
        setLoginError("Session expired. Please sign in again.");
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load logs");
      setLogs(data.logs || []);
      setTotalMatched(data.totalMatched ?? (data.logs || []).length);
      setSummary(data.summary || {});
      setQueriedAt(data.queriedAt || "");
      setDashStatus("");
    } catch (err: unknown) {
      setDashStatus(`Error: ${err instanceof Error ? err.message : "Failed to load logs"}`);
    }
  }, [token, hours, limit, client, route, q, clearSession]);

  useEffect(() => {
    if (!token) return;
    loadLogs();
    if (!autoRefresh) return;
    const id = setInterval(loadLogs, 10000);
    return () => clearInterval(id);
  }, [token, autoRefresh, loadLogs]);

  return (
    <div className="min-h-screen bg-[#0b0d12] text-[#eef2ff] px-4 py-6 md:px-8">
      <Script
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onLoad={() => setGsiReady(true)}
      />

      <div className="max-w-[1380px] mx-auto">
        <header className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <h1 className="text-xl font-bold flex items-center gap-2.5">
            Watcher API Logs
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/40">
              Admin
            </span>
          </h1>
          {token && (
            <div className="flex items-center gap-3 text-sm">
              <span className="font-mono text-xs text-slate-300">{email || "Admin"}</span>
              {!hasAppAdminSession && (
                <button
                  type="button"
                  onClick={clearSession}
                  className="px-3 py-1.5 rounded-lg bg-[#1a2030] border border-[#262e42] hover:border-indigo-500 text-xs font-semibold"
                >
                  Sign out
                </button>
              )}
            </div>
          )}
        </header>

        {!token ? (
          <section className="max-w-md mx-auto mt-14 bg-[#131722] border border-[#262e42] rounded-xl p-6 text-center">
            <h2 className="text-lg font-semibold mb-2">Admin Access</h2>
            {appAuthLoading ? (
              <p className="text-sm text-[#8b95b0] mb-4">Checking your Watcher Google session...</p>
            ) : appUser && appEmail !== ADMIN_EMAIL ? (
              <p className="text-sm text-amber-300 mb-4">
                Signed in as <span className="font-mono">{appUser.email}</span>. Admin access is enabled only for{" "}
                <span className="font-mono">{ADMIN_EMAIL}</span>.
              </p>
            ) : (
              <p className="text-sm text-[#8b95b0] mb-5">
                Sign in with <span className="font-mono">{ADMIN_EMAIL}</span> (or sign in via{" "}
                <Link href="/settings" className="text-indigo-400 underline">
                  Settings
                </Link>
                ) to view Watcher API request logs.
              </p>
            )}
            <div ref={googleBtnRef} className="flex justify-center min-h-[44px]" />
            {!googleClientId && (
              <p className="text-xs text-[#8b95b0] mt-2">Loading Google Sign-In...</p>
            )}
            <div className="mt-5 pt-4 border-t border-[#262e42]">
              <details>
                <summary className="cursor-pointer text-xs text-[#8b95b0]">
                  Or sign in with Admin Secret
                </summary>
                <form onSubmit={handleSecretSubmit} className="flex gap-2 mt-3">
                  <input
                    type="password"
                    value={secretInput}
                    onChange={(e) => setSecretInput(e.target.value)}
                    placeholder="ADMIN_SECRET"
                    className="flex-1 bg-[#1a2030] border border-[#262e42] rounded-lg px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-sm font-semibold text-white"
                  >
                    Unlock
                  </button>
                </form>
              </details>
            </div>
            {loginError && <p className="text-sm text-red-300 mt-3">{loginError}</p>}
          </section>
        ) : (
          <section className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-[#131722] border border-[#262e42] rounded-xl p-4">
                <div className="text-xs uppercase tracking-wider text-[#8b95b0]">Requests (24h)</div>
                <div className="text-2xl font-bold mt-1">{summary.total24h ?? 0}</div>
              </div>
              <div className="bg-[#131722] border border-[#262e42] rounded-xl p-4">
                <div className="text-xs uppercase tracking-wider text-[#8b95b0]">Errors (24h)</div>
                <div className="text-2xl font-bold mt-1">{summary.errors24h ?? 0}</div>
              </div>
              <div className="bg-[#131722] border border-[#262e42] rounded-xl p-4">
                <div className="text-xs uppercase tracking-wider text-[#8b95b0]">Devices (24h)</div>
                <div className="text-2xl font-bold mt-1">{summary.uniqueDevices24h ?? 0}</div>
              </div>
              <div className="bg-[#131722] border border-[#262e42] rounded-xl p-4">
                <div className="text-xs uppercase tracking-wider text-[#8b95b0]">Locations (24h)</div>
                <div className="text-2xl font-bold mt-1">{summary.uniqueLocations24h ?? 0}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="bg-[#131722] border border-[#262e42] rounded-xl p-4">
                <div className="text-xs uppercase tracking-wider text-[#8b95b0]">Clients (24h)</div>
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {(summary.topClients || []).map((c) => (
                    <button
                      key={c.client}
                      type="button"
                      onClick={() => setClient(c.client)}
                      className="text-xs px-2.5 py-1 rounded-lg bg-[#1a2030] border border-[#262e42] hover:border-indigo-500"
                    >
                      {c.client} ({c.count})
                    </button>
                  ))}
                </div>
              </div>
              <div className="bg-[#131722] border border-[#262e42] rounded-xl p-4">
                <div className="text-xs uppercase tracking-wider text-[#8b95b0]">Top Devices (24h)</div>
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {(summary.topDevices || []).map((d) => (
                    <button
                      key={d.name}
                      type="button"
                      onClick={() => setQ(d.name)}
                      className="text-xs px-2.5 py-1 rounded-lg bg-[#1a2030] border border-[#262e42] hover:border-indigo-500"
                    >
                      {d.name} ({d.count})
                    </button>
                  ))}
                </div>
              </div>
              <div className="bg-[#131722] border border-[#262e42] rounded-xl p-4">
                <div className="text-xs uppercase tracking-wider text-[#8b95b0]">Top Locations (24h)</div>
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {(summary.topLocations || []).map((l) => (
                    <button
                      key={l.label}
                      type="button"
                      onClick={() => setQ(l.label)}
                      className="text-xs px-2.5 py-1 rounded-lg bg-[#1a2030] border border-[#262e42] hover:border-indigo-500"
                    >
                      {l.label} ({l.count})
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-[#131722] border border-[#262e42] rounded-xl p-4">
              <div className="flex flex-wrap gap-2.5 items-center mb-3">
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") loadLogs();
                  }}
                  placeholder="Search client, device, location, IP, route, email..."
                  className="flex-1 min-w-[220px] bg-[#1a2030] border border-[#262e42] rounded-lg px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
                <select
                  value={client}
                  onChange={(e) => setClient(e.target.value)}
                  className="bg-[#1a2030] border border-[#262e42] rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">All clients</option>
                  <option value="android">android</option>
                  <option value="tauri">tauri</option>
                  <option value="web">web</option>
                  <option value="ios">ios</option>
                  <option value="github-actions">github-actions</option>
                  <option value="cron">cron</option>
                  <option value="bot">bot</option>
                  <option value="script">script</option>
                  <option value="unknown">unknown</option>
                </select>
                <select
                  value={route}
                  onChange={(e) => setRoute(e.target.value)}
                  className="bg-[#1a2030] border border-[#262e42] rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">All routes</option>
                  <option value="gemini">gemini</option>
                  <option value="sync">sync</option>
                  <option value="tmdb">tmdb</option>
                  <option value="auth">auth</option>
                  <option value="push-token">push-token</option>
                  <option value="torrent">torrent</option>
                  <option value="get_stream">get_stream</option>
                  <option value="embed">embed</option>
                  <option value="health">health</option>
                </select>
                <select
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  className="bg-[#1a2030] border border-[#262e42] rounded-lg px-3 py-2 text-sm"
                >
                  <option value="1">Last 1h</option>
                  <option value="24">Last 24h</option>
                  <option value="168">Last 7d</option>
                </select>
                <select
                  value={limit}
                  onChange={(e) => setLimit(e.target.value)}
                  className="bg-[#1a2030] border border-[#262e42] rounded-lg px-3 py-2 text-sm"
                >
                  <option value="50">50 rows</option>
                  <option value="100">100 rows</option>
                  <option value="250">250 rows</option>
                </select>
                <label className="text-xs text-[#8b95b0] flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={autoRefresh}
                    onChange={(e) => setAutoRefresh(e.target.checked)}
                  />
                  Auto (10s)
                </label>
                <button
                  type="button"
                  onClick={loadLogs}
                  className="px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-sm font-semibold text-white"
                >
                  Refresh
                </button>
              </div>

              <div className="text-xs text-[#8b95b0] mb-3">
                {dashStatus || `Showing ${logs.length} of ${totalMatched} matching requests · Updated ${fmtTime(queriedAt)}`}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-[#8b95b0] border-b border-[#262e42]">
                      <th className="py-2.5 px-2">Time</th>
                      <th className="py-2.5 px-2">Client</th>
                      <th className="py-2.5 px-2">Route</th>
                      <th className="py-2.5 px-2">Status</th>
                      <th className="py-2.5 px-2">Device</th>
                      <th className="py-2.5 px-2">Location &amp; IP</th>
                      <th className="py-2.5 px-2">User / Extra</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logs.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-4 px-2 text-xs text-[#8b95b0]">
                          No request logs match the current filter.
                        </td>
                      </tr>
                    ) : (
                      logs.map((r, i) => {
                        const st = Number(r.status || 200);
                        const statusCls =
                          st >= 500
                            ? "bg-red-500/20 text-red-300"
                            : st >= 400
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-emerald-500/20 text-emerald-300";
                        const dev = r.device || {};
                        const loc = r.location || {};
                        const clientName = r.clientPlatform || dev.platform || "unknown";
                        return (
                          <tr
                            key={r.requestId || `${r.createdAt}-${i}`}
                            className="border-b border-[#262e42] hover:bg-white/[0.02] align-top"
                          >
                            <td className="py-2.5 px-2 font-mono text-xs whitespace-nowrap">
                              {fmtTime(r.createdAt)}
                              <div className="text-[#8b95b0]">{r.durationMs ?? 0}ms</div>
                            </td>
                            <td className="py-2.5 px-2">
                              <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                                {clientName}
                              </span>
                            </td>
                            <td className="py-2.5 px-2 font-mono text-xs">
                              {r.method} {r.route}
                              <div className="text-[#8b95b0] break-all">{r.path}</div>
                            </td>
                            <td className="py-2.5 px-2">
                              <span className={`px-2 py-0.5 rounded text-xs font-semibold ${statusCls}`}>
                                {st}
                              </span>
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="font-semibold text-xs">{dev.name || "Unknown"}</div>
                              <div className="text-xs text-[#8b95b0]">
                                {[dev.os, dev.appVersion ? `v${dev.appVersion}` : ""].filter(Boolean).join(" · ")}
                              </div>
                              <div className="text-[11px] font-mono text-[#8b95b0] break-all">
                                {dev.userAgent || ""}
                              </div>
                            </td>
                            <td className="py-2.5 px-2">
                              <div className="font-semibold text-xs">{loc.label || "Unknown"}</div>
                              <div className="text-xs font-mono text-[#8b95b0]">
                                {r.ip || ""}
                                {loc.timezone ? ` · ${loc.timezone}` : ""}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 font-mono text-xs">
                              <div>{r.userEmail || r.userRef || "anonymous"}</div>
                              {r.meta && (
                                <div className="text-[#8b95b0] break-all">{JSON.stringify(r.meta)}</div>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
