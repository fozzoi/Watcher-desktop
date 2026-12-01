// src/utils/chatStorage.ts
// Local persistence and sync helpers for AI companion history, detail-page chats, and detail vibes

import { AsyncStorage } from './storage';

export const CONVOS_KEY = 'watcher.chat.conversations.v1';
export const MEMORY_KEY = 'watcher.chat.userMemory.v1';
export const AI_NAME_KEY = 'watcher.chat.aiName.v1';
export const DETAIL_CHATS_KEY = 'watcher.detail.chats.v1';
export const DETAIL_VIBES_KEY = 'watcher.detail.vibes.v1';

export const MAX_DETAIL_CHATS = 40;
export const MAX_DETAIL_CHAT_MESSAGES = 30;
export const MAX_DETAIL_CHAT_MESSAGE_CHARS = 2500;
export const MAX_DETAIL_VIBES = 40;
export const MAX_DETAIL_VIBE_ITEMS = 15;

export type StoredMessage = Record<string, any>;

export type Conversation = {
  id: string;
  title: string;
  messages: StoredMessage[];
  updatedAt: number;
};

export type DetailMediaType = 'movie' | 'tv';

export type DetailChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
};

export type DetailChatEntry = {
  key: string;
  mediaId: number;
  mediaType: DetailMediaType;
  title: string;
  posterPath?: string | null;
  messages: DetailChatMessage[];
  updatedAt: number;
  clearedAt?: number;
};

export type DetailVibeItem = {
  id: number;
  media_type: DetailMediaType;
  title: string;
  name: string;
  poster_path: string | null;
  release_date: string | null;
  first_air_date: string | null;
  vote_average: number | null;
  overview: string;
};

export type DetailVibeEntry = {
  key: string;
  mediaId: number;
  mediaType: DetailMediaType;
  title: string;
  posterPath?: string | null;
  items: DetailVibeItem[];
  updatedAt: number;
  clearedAt?: number;
};

export type AiChatSyncPatch = {
  conversations?: Conversation[];
  userMemory?: string;
  aiName?: string;
  detailChats?: Record<string, DetailChatEntry>;
  detailVibes?: Record<string, DetailVibeEntry>;
};

let onAiChatChangedListener: ((patch: AiChatSyncPatch) => void) | null = null;

export function setOnAiChatChangedListener(listener: ((patch: AiChatSyncPatch) => void) | null) {
  onAiChatChangedListener = listener;
}

function notifyAiChatChanged(patch: AiChatSyncPatch) {
  onAiChatChangedListener?.(patch);
}

export function buildDetailMediaKey(mediaType: string | undefined, mediaId: number | string): string {
  const normalizedType: DetailMediaType = mediaType === 'tv' ? 'tv' : 'movie';
  return `${normalizedType}:${Number(mediaId)}`;
}

async function readRecord<T>(key: string): Promise<Record<string, T>> {
  try {
    const raw = await AsyncStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function capRecordByUpdatedAt<T extends { updatedAt?: number }>(
  record: Record<string, T>,
  maxEntries: number,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record)
      .sort(([, a], [, b]) => Number(b?.updatedAt || 0) - Number(a?.updatedAt || 0))
      .slice(0, maxEntries),
  );
}

// ── Conversations ───────────────────────────────────────────────

export async function listConversations(): Promise<Conversation[]> {
  try {
    const raw = await AsyncStorage.getItem(CONVOS_KEY);
    const all: Conversation[] = raw ? JSON.parse(raw) : [];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveConversation(convo: Conversation): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(CONVOS_KEY);
    const all: Conversation[] = raw ? JSON.parse(raw) : [];
    const idx = all.findIndex((c) => c.id === convo.id);
    if (idx >= 0) all[idx] = convo;
    else all.push(convo);
    await AsyncStorage.setItem(CONVOS_KEY, JSON.stringify(all));
    notifyAiChatChanged({ conversations: [convo] });
  } catch (e) {
    console.error('Failed to save conversation', e);
  }
}

export async function deleteConversation(id: string): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(CONVOS_KEY);
    const all: Conversation[] = raw ? JSON.parse(raw) : [];
    await AsyncStorage.setItem(CONVOS_KEY, JSON.stringify(all.filter((c) => c.id !== id)));
  } catch (e) {
    console.error('Failed to delete conversation', e);
  }
}

export function titleFromFirstMessage(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  return trimmed.length > 40 ? trimmed.slice(0, 40) + '…' : trimmed || 'New chat';
}

// ── User memory ─────────────────────────────────────────────────

export async function getUserMemory(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(MEMORY_KEY)) ?? '';
  } catch {
    return '';
  }
}

export async function setUserMemory(memory: string): Promise<void> {
  try {
    const trimmed = memory.trim();
    await AsyncStorage.setItem(MEMORY_KEY, trimmed);
    notifyAiChatChanged({ userMemory: trimmed });
  } catch (e) {
    console.error('Failed to set user memory', e);
  }
}

export async function clearUserMemory(): Promise<void> {
  try {
    await AsyncStorage.removeItem(MEMORY_KEY);
    notifyAiChatChanged({ userMemory: '' });
  } catch (e) {
    console.error('Failed to clear user memory', e);
  }
}

// ── AI assistant name ───────────────────────────────────────────

export async function getAiName(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(AI_NAME_KEY)) ?? 'Cine';
  } catch {
    return 'Cine';
  }
}

export async function setAiName(name: string): Promise<void> {
  try {
    const trimmed = name.trim();
    await AsyncStorage.setItem(AI_NAME_KEY, trimmed);
    notifyAiChatChanged({ aiName: trimmed || 'Cine' });
  } catch (e) {
    console.error('Failed to set AI name', e);
  }
}

// ── Details-page Movie/TV AI Chat History ───────────────────────

export async function getDetailChat(
  mediaType: string | undefined,
  mediaId: number | string,
): Promise<DetailChatEntry | null> {
  const idNum = Number(mediaId);
  if (!Number.isFinite(idNum) || idNum <= 0) return null;
  const key = buildDetailMediaKey(mediaType, idNum);
  const all = await readRecord<DetailChatEntry>(DETAIL_CHATS_KEY);
  const entry = all[key];
  return entry && Array.isArray(entry.messages) ? entry : null;
}

export async function listDetailChats(): Promise<DetailChatEntry[]> {
  const all = await readRecord<DetailChatEntry>(DETAIL_CHATS_KEY);
  return Object.values(all)
    .filter((entry) => entry && Array.isArray(entry.messages) && entry.messages.length > 0)
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

export async function saveDetailChat(params: {
  mediaId: number;
  mediaType?: string;
  title?: string;
  posterPath?: string | null;
  messages: DetailChatMessage[];
}): Promise<DetailChatEntry | null> {
  const idNum = Number(params.mediaId);
  if (!Number.isFinite(idNum) || idNum <= 0) return null;
  const mediaType: DetailMediaType = params.mediaType === 'tv' ? 'tv' : 'movie';
  const key = buildDetailMediaKey(mediaType, idNum);
  const now = Date.now();
  const normalizedMessages: DetailChatMessage[] = (params.messages || [])
    .slice(-MAX_DETAIL_CHAT_MESSAGES)
    .map((m, index) => ({
      id: m.id || `m-${now}-${index}`,
      role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      text: String(m.text || '').slice(0, MAX_DETAIL_CHAT_MESSAGE_CHARS),
      timestamp: typeof m.timestamp === 'number' ? m.timestamp : now,
    }))
    .filter((m) => m.text.length > 0);

  const entry: DetailChatEntry = {
    key,
    mediaId: idNum,
    mediaType,
    title: String(params.title || '').slice(0, 200),
    posterPath: params.posterPath ? String(params.posterPath).slice(0, 200) : null,
    messages: normalizedMessages,
    updatedAt: now,
  };

  const all = await readRecord<DetailChatEntry>(DETAIL_CHATS_KEY);
  all[key] = entry;
  const capped = capRecordByUpdatedAt(all, MAX_DETAIL_CHATS);
  await AsyncStorage.setItem(DETAIL_CHATS_KEY, JSON.stringify(capped));
  notifyAiChatChanged({ detailChats: { [key]: entry } });
  return entry;
}

export async function clearDetailChat(params: {
  mediaId: number;
  mediaType?: string;
  title?: string;
  posterPath?: string | null;
}): Promise<void> {
  const idNum = Number(params.mediaId);
  if (!Number.isFinite(idNum) || idNum <= 0) return;
  const mediaType: DetailMediaType = params.mediaType === 'tv' ? 'tv' : 'movie';
  const key = buildDetailMediaKey(mediaType, idNum);
  const now = Date.now();
  const entry: DetailChatEntry = {
    key,
    mediaId: idNum,
    mediaType,
    title: String(params.title || '').slice(0, 200),
    posterPath: params.posterPath ? String(params.posterPath).slice(0, 200) : null,
    messages: [],
    updatedAt: now,
    clearedAt: now,
  };
  const all = await readRecord<DetailChatEntry>(DETAIL_CHATS_KEY);
  all[key] = entry;
  const capped = capRecordByUpdatedAt(all, MAX_DETAIL_CHATS);
  await AsyncStorage.setItem(DETAIL_CHATS_KEY, JSON.stringify(capped));
  notifyAiChatChanged({ detailChats: { [key]: entry } });
}

// ── Details-page Vibe Recommendations & History ─────────────────

export function compactVibeItems(items: any[]): DetailVibeItem[] {
  if (!Array.isArray(items)) return [];
  const compact: DetailVibeItem[] = [];
  for (const raw of items.slice(0, MAX_DETAIL_VIBE_ITEMS)) {
    const id = Number(raw?.id);
    if (!Number.isFinite(id) || id <= 0) continue;
    const fallbackType: DetailMediaType = raw?.first_air_date && !raw?.release_date ? 'tv' : 'movie';
    const mediaType: DetailMediaType = raw?.media_type === 'tv' || raw?.media_type === 'movie'
      ? raw.media_type
      : fallbackType;
    compact.push({
      id,
      media_type: mediaType,
      title: String(raw.title || raw.name || '').slice(0, 200),
      name: String(raw.name || raw.title || '').slice(0, 200),
      poster_path: raw.poster_path ? String(raw.poster_path).slice(0, 200) : null,
      release_date: raw.release_date ? String(raw.release_date).slice(0, 30) : null,
      first_air_date: raw.first_air_date ? String(raw.first_air_date).slice(0, 30) : null,
      vote_average: typeof raw.vote_average === 'number' && Number.isFinite(raw.vote_average)
        ? Number(raw.vote_average.toFixed(1))
        : null,
      overview: raw.overview ? String(raw.overview).slice(0, 350) : '',
    });
  }
  return compact;
}

export async function getDetailVibe(
  mediaType: string | undefined,
  mediaId: number | string,
): Promise<DetailVibeEntry | null> {
  const idNum = Number(mediaId);
  if (!Number.isFinite(idNum) || idNum <= 0) return null;
  const key = buildDetailMediaKey(mediaType, idNum);
  const all = await readRecord<DetailVibeEntry>(DETAIL_VIBES_KEY);
  const entry = all[key];
  return entry && Array.isArray(entry.items) && entry.items.length > 0 ? entry : null;
}

export async function listDetailVibes(): Promise<DetailVibeEntry[]> {
  const all = await readRecord<DetailVibeEntry>(DETAIL_VIBES_KEY);
  return Object.values(all)
    .filter((entry) => entry && Array.isArray(entry.items) && entry.items.length > 0)
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
}

export async function saveDetailVibe(params: {
  mediaId: number;
  mediaType?: string;
  title?: string;
  posterPath?: string | null;
  items: any[];
}): Promise<DetailVibeEntry | null> {
  const idNum = Number(params.mediaId);
  if (!Number.isFinite(idNum) || idNum <= 0) return null;
  const mediaType: DetailMediaType = params.mediaType === 'tv' ? 'tv' : 'movie';
  const key = buildDetailMediaKey(mediaType, idNum);
  const now = Date.now();
  const compactItems = compactVibeItems(params.items);
  if (compactItems.length === 0) return null;

  const entry: DetailVibeEntry = {
    key,
    mediaId: idNum,
    mediaType,
    title: String(params.title || '').slice(0, 200),
    posterPath: params.posterPath ? String(params.posterPath).slice(0, 200) : null,
    items: compactItems,
    updatedAt: now,
  };

  const all = await readRecord<DetailVibeEntry>(DETAIL_VIBES_KEY);
  all[key] = entry;
  const capped = capRecordByUpdatedAt(all, MAX_DETAIL_VIBES);
  await AsyncStorage.setItem(DETAIL_VIBES_KEY, JSON.stringify(capped));
  notifyAiChatChanged({ detailVibes: { [key]: entry } });
  return entry;
}

export async function clearDetailVibe(params: {
  mediaId: number;
  mediaType?: string;
  title?: string;
  posterPath?: string | null;
}): Promise<void> {
  const idNum = Number(params.mediaId);
  if (!Number.isFinite(idNum) || idNum <= 0) return;
  const mediaType: DetailMediaType = params.mediaType === 'tv' ? 'tv' : 'movie';
  const key = buildDetailMediaKey(mediaType, idNum);
  const now = Date.now();
  const entry: DetailVibeEntry = {
    key,
    mediaId: idNum,
    mediaType,
    title: String(params.title || '').slice(0, 200),
    posterPath: params.posterPath ? String(params.posterPath).slice(0, 200) : null,
    items: [],
    updatedAt: now,
    clearedAt: now,
  };
  const all = await readRecord<DetailVibeEntry>(DETAIL_VIBES_KEY);
  all[key] = entry;
  const capped = capRecordByUpdatedAt(all, MAX_DETAIL_VIBES);
  await AsyncStorage.setItem(DETAIL_VIBES_KEY, JSON.stringify(capped));
  notifyAiChatChanged({ detailVibes: { [key]: entry } });
}

// ── Shared Sync Sanitization & Merge Helpers ────────────────────

export function sanitizeDetailRecordForSync(
  rawRecord: any,
  kind: 'detailChats' | 'detailVibes',
  maxEntries: number,
): Record<string, any> | undefined {
  if (!rawRecord || typeof rawRecord !== 'object' || Array.isArray(rawRecord)) return undefined;
  const entries: [string, any][] = [];
  for (const [rawKey, entry] of Object.entries(rawRecord as Record<string, any>)) {
    if (!entry || typeof entry !== 'object') continue;
    const mediaId = Number(entry.mediaId ?? entry.id ?? rawKey.split(':')[1]);
    if (!Number.isFinite(mediaId) || mediaId <= 0) continue;
    const mediaType: DetailMediaType = entry.mediaType === 'tv' || rawKey.startsWith('tv:') ? 'tv' : 'movie';
    const key = `${mediaType}:${mediaId}`;
    const updatedAt = typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now();
    const clearedAt = typeof entry.clearedAt === 'number' && entry.clearedAt > 0 ? entry.clearedAt : undefined;
    if (kind === 'detailChats') {
      const messages = Array.isArray(entry.messages)
        ? entry.messages.slice(-MAX_DETAIL_CHAT_MESSAGES).map((m: any, i: number) => ({
            id: typeof m?.id === 'string' && m.id ? m.id.slice(0, 64) : `m-${updatedAt}-${i}`,
            role: (m?.role === 'assistant' || m?.role === 'model' || m?.role === 'bot' ? 'assistant' : 'user') as 'user' | 'assistant',
            text: String(m?.text || '').slice(0, MAX_DETAIL_CHAT_MESSAGE_CHARS),
            timestamp: typeof m?.timestamp === 'number' ? m.timestamp : updatedAt,
          })).filter((m: any) => m.text.length > 0)
        : [];
      if (messages.length === 0 && !clearedAt) continue;
      entries.push([
        key,
        {
          key,
          mediaId,
          mediaType,
          title: String(entry.title || '').slice(0, 200),
          posterPath: entry.posterPath ? String(entry.posterPath).slice(0, 200) : null,
          updatedAt,
          ...(clearedAt ? { clearedAt } : {}),
          messages,
        },
      ]);
    } else {
      const items = compactVibeItems(entry.items);
      if (items.length === 0 && !clearedAt) continue;
      entries.push([
        key,
        {
          key,
          mediaId,
          mediaType,
          title: String(entry.title || '').slice(0, 200),
          posterPath: entry.posterPath ? String(entry.posterPath).slice(0, 200) : null,
          updatedAt,
          ...(clearedAt ? { clearedAt } : {}),
          items,
        },
      ]);
    }
  }
  entries.sort(([, a], [, b]) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0));
  return Object.fromEntries(entries.slice(0, maxEntries));
}

export function mergeAiRecordByUpdatedAt<T extends { updatedAt?: number }>(
  localMap: Record<string, T> | undefined,
  remoteMap: Record<string, T> | undefined,
  maxEntries: number,
): Record<string, T> {
  const merged = new Map<string, T>();
  for (const [k, v] of Object.entries(localMap || {})) {
    if (v) merged.set(k, v);
  }
  for (const [k, v] of Object.entries(remoteMap || {})) {
    if (!v) continue;
    const prev = merged.get(k);
    if (!prev || Number(v.updatedAt || 0) >= Number(prev.updatedAt || 0)) {
      merged.set(k, v);
    }
  }
  return Object.fromEntries(
    Array.from(merged.entries())
      .sort(([, a], [, b]) => Number(b?.updatedAt || 0) - Number(a?.updatedAt || 0))
      .slice(0, maxEntries),
  );
}

export const MAX_AI_CONVERSATIONS = 60;
export const MAX_AI_MESSAGES = 120;
export const MAX_AI_MESSAGE_CHARS = 4000;
export const MAX_AI_MESSAGE_MEDIA = 20;
export const MAX_AI_TABLE_COLS = 10;
export const MAX_AI_TABLE_ROWS = 30;
export const MAX_AI_LIST_ITEMS = 30;
const VALID_AI_MESSAGE_KINDS = new Set(['text', 'movies', 'actors', 'movie_detail', 'table', 'list', 'error']);

function normalizeAiRole(rawRole: any, hasRich = false): 'user' | 'bot' | 'assistant' {
  const role = String(rawRole || '').toLowerCase();
  if (role === 'bot') return 'bot';
  if (role === 'assistant' || role === 'model') return 'assistant';
  if (!role && hasRich) return 'bot';
  return 'user';
}

function sanitizeAiActor(raw: any) {
  if (!raw || typeof raw !== 'object') return null;
  const rawId = raw.id;
  const id = typeof rawId === 'number' && Number.isFinite(rawId) && rawId > 0
    ? rawId
    : String(rawId || '').trim().slice(0, 64);
  const name = String(raw.name || '').trim().slice(0, 120);
  if (!id || !name) return null;
  return {
    id,
    name,
    profile_path: raw.profile_path ? String(raw.profile_path).slice(0, 200) : null,
    ...(raw.known_for_department ? { known_for_department: String(raw.known_for_department).slice(0, 80) } : {}),
    ...(typeof raw.known_for === 'string' && raw.known_for.trim()
      ? { known_for: raw.known_for.trim().slice(0, 200) }
      : {}),
  };
}

function sanitizeAiListItem(raw: any) {
  if (typeof raw === 'string') {
    const trimmed = raw.trim().slice(0, 240);
    return trimmed || null;
  }
  if (!raw || typeof raw !== 'object') return null;
  const title = raw.title ? String(raw.title).slice(0, 200) : '';
  const subtitle = raw.subtitle ? String(raw.subtitle).slice(0, 240) : '';
  const value = raw.value ? String(raw.value).slice(0, 120) : '';
  const tag = raw.tag ? String(raw.tag).slice(0, 60) : '';
  if (!title && !subtitle && !value) return null;
  return {
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(value ? { value } : {}),
    ...(tag ? { tag } : {}),
  };
}

export function compactAiMediaItems(items: any[]): DetailVibeItem[] {
  if (!Array.isArray(items)) return [];
  const compact: DetailVibeItem[] = [];
  for (let i = 0; i < items.length && compact.length < MAX_AI_MESSAGE_MEDIA; i += MAX_DETAIL_VIBE_ITEMS) {
    compact.push(...compactVibeItems(items.slice(i, i + MAX_DETAIL_VIBE_ITEMS)));
  }
  return compact.slice(0, MAX_AI_MESSAGE_MEDIA);
}

export function sanitizeAiConversationMessageForSync(message: any, index = 0): StoredMessage | null {
  if (!message || typeof message !== 'object') return null;
  if (message.kind === 'typing') return null;

  const tsNum = Number(message.timestamp);
  const timestamp = Number.isFinite(tsNum) && tsNum > 0 ? tsNum : Date.now();
  const id = typeof message.id === 'string' && message.id
    ? message.id.slice(0, 64)
    : (typeof message.id === 'number' && Number.isFinite(message.id)
      ? message.id
      : `msg-${timestamp}-${index}`);
  const text = String(message.text || '').slice(0, MAX_AI_MESSAGE_CHARS);

  const movies = Array.isArray(message.movies) ? compactAiMediaItems(message.movies) : [];
  const movie = message.movie ? compactAiMediaItems([message.movie])[0] ?? null : null;
  const titles = Array.isArray(message.titles)
    ? message.titles.slice(0, MAX_AI_MESSAGE_MEDIA).map((t: any) => String(t || '').trim().slice(0, 200)).filter(Boolean)
    : [];
  const actors = Array.isArray(message.actors)
    ? message.actors.slice(0, MAX_AI_MESSAGE_MEDIA).map(sanitizeAiActor).filter(Boolean)
    : [];

  const rawHeaders = Array.isArray(message.headers) ? message.headers : message.tableHeaders;
  const rawRows = Array.isArray(message.rows) ? message.rows : message.tableRows;
  const headers = Array.isArray(rawHeaders)
    ? rawHeaders.slice(0, MAX_AI_TABLE_COLS).map((h: any) => String(h ?? '').slice(0, 80))
    : [];
  const rows = Array.isArray(rawRows)
    ? rawRows.slice(0, MAX_AI_TABLE_ROWS)
      .filter(Array.isArray)
      .map((row: any[]) => row.slice(0, MAX_AI_TABLE_COLS).map((cell: any) => (
        typeof cell === 'number' && Number.isFinite(cell) ? cell : String(cell ?? '').slice(0, 200)
      )))
    : [];

  const rawListTitle = message.title ?? message.listTitle;
  const rawListItems = Array.isArray(message.items) ? message.items : message.listItems;
  const items = Array.isArray(rawListItems)
    ? rawListItems.slice(0, MAX_AI_LIST_ITEMS).map(sanitizeAiListItem).filter(Boolean)
    : [];

  const hasRich = movies.length > 0
    || Boolean(movie)
    || titles.length > 0
    || actors.length > 0
    || (headers.length > 0 && rows.length > 0)
    || items.length > 0;

  if (!text && !hasRich) return null;

  const inferredKind = movies.length > 0
    ? 'movies'
    : movie
      ? 'movie_detail'
      : actors.length > 0
        ? 'actors'
        : rows.length > 0
          ? 'table'
          : items.length > 0
            ? 'list'
            : 'text';
  const rawKind = typeof message.kind === 'string' ? message.kind : '';
  const kind = VALID_AI_MESSAGE_KINDS.has(rawKind) ? rawKind : inferredKind;

  const out: StoredMessage = {
    id,
    role: normalizeAiRole(message.role, hasRich),
    kind,
    text,
    timestamp,
  };

  if (movies.length > 0) out.movies = movies;
  if (movie) out.movie = movie;
  if (titles.length > 0) out.titles = titles;
  if (actors.length > 0) out.actors = actors;
  if (typeof rawListTitle === 'string' && rawListTitle.trim()) {
    out.title = rawListTitle.trim().slice(0, 160);
  }
  if (headers.length > 0 && rows.length > 0) {
    out.headers = headers;
    out.rows = rows;
  }
  if (items.length > 0) {
    out.items = items;
    if (typeof message.ordered === 'boolean') out.ordered = message.ordered;
  }
  if (kind === 'error' && typeof message.retryText === 'string' && message.retryText) {
    out.retryText = message.retryText.slice(0, 1000);
  }

  return out;
}

export function messageHasRichPayload(m: any): boolean {
  if (!m || typeof m !== 'object') return false;
  return Boolean(
    (Array.isArray(m.movies) && m.movies.length > 0)
    || m.movie
    || (Array.isArray(m.titles) && m.titles.length > 0)
    || (Array.isArray(m.actors) && m.actors.length > 0)
    || (Array.isArray(m.rows) && m.rows.length > 0)
    || (Array.isArray(m.tableRows) && m.tableRows.length > 0)
    || (Array.isArray(m.items) && m.items.length > 0)
    || (Array.isArray(m.listItems) && m.listItems.length > 0)
  );
}

export function conversationRichnessScore(c: any): number {
  const msgs = Array.isArray(c?.messages) ? c.messages : [];
  let total = msgs.length;
  for (const m of msgs) {
    if (!m || typeof m !== 'object') continue;
    if (m.role && m.role !== 'user') total += 2;
    if (messageHasRichPayload(m)) total += 5;
    if (m.kind && m.kind !== 'text') total += 1;
  }
  return total;
}

export function mergeConversationEntries(existing: any, incoming: any): Conversation {
  if (!existing) return incoming;
  if (!incoming) return existing;

  const existingUpdated = Number(existing.updatedAt || 0);
  const incomingUpdated = Number(incoming.updatedAt || 0);
  const preferIncoming = incomingUpdated > existingUpdated
    || (incomingUpdated === existingUpdated && conversationRichnessScore(incoming) >= conversationRichnessScore(existing));

  const winner = preferIncoming ? incoming : existing;
  const loser = preferIncoming ? existing : incoming;

  const winnerMsgs: any[] = Array.isArray(winner.messages) ? winner.messages : [];
  const loserMsgs: any[] = Array.isArray(loser.messages) ? loser.messages : [];
  const loserById = new Map<string, any>();
  for (const lm of loserMsgs) {
    if (lm?.id !== undefined && lm?.id !== null) loserById.set(String(lm.id), lm);
  }

  const findLoserMsg = (wm: any) => {
    if (wm?.id !== undefined && wm?.id !== null) {
      const byId = loserById.get(String(wm.id));
      if (byId) return byId;
    }
    const wmText = String(wm?.text || '').trim();
    const wmTs = Number(wm?.timestamp || 0);
    if (!wmText) return undefined;
    return loserMsgs.find((cand) => (
      String(cand?.text || '').trim() === wmText
      && (wmTs === 0 || Number(cand?.timestamp || 0) === 0 || Math.abs(Number(cand?.timestamp || 0) - wmTs) <= 5000)
    ));
  };

  const enrichedMessages = winnerMsgs.map((wm) => {
    const lm = findLoserMsg(wm);
    if (!lm) return wm;
    if (String(lm.text || '').trim() !== String(wm?.text || '').trim()) return wm;

    const patched: Record<string, any> = { ...wm };
    if (patched.role === 'user' && lm.role && lm.role !== 'user') {
      patched.role = lm.role;
    }
    if (!messageHasRichPayload(patched) && messageHasRichPayload(lm)) {
      if (lm.kind && (!patched.kind || patched.kind === 'text')) patched.kind = lm.kind;
      if (lm.movies?.length) patched.movies = lm.movies;
      if (lm.movie) patched.movie = lm.movie;
      if (lm.titles?.length) patched.titles = lm.titles;
      if (lm.actors?.length) patched.actors = lm.actors;
      if (lm.title || lm.listTitle) patched.title = lm.title || lm.listTitle;
      const lmHeaders = lm.headers ?? lm.tableHeaders;
      const lmRows = lm.rows ?? lm.tableRows;
      if (lmHeaders?.length && lmRows?.length) {
        patched.headers = lmHeaders;
        patched.rows = lmRows;
      }
      const lmItems = lm.items ?? lm.listItems;
      if (lmItems?.length) {
        patched.items = lmItems;
        if (typeof lm.ordered === 'boolean') patched.ordered = lm.ordered;
      }
    }
    return patched;
  });

  return {
    ...winner,
    title: winner.title || loser.title || '',
    updatedAt: Math.max(existingUpdated, incomingUpdated) || winner.updatedAt || Date.now(),
    messages: enrichedMessages,
  };
}

export function sanitizeAiConversationsForSync(conversations: any[]): Conversation[] {
  if (!Array.isArray(conversations)) return [];
  return conversations
    .map((c: any) => ({
      id: String(c?.id || '').slice(0, 64),
      title: String(c?.title || '').slice(0, 100),
      updatedAt: typeof c?.updatedAt === 'number' ? c.updatedAt : Date.now(),
      messages: Array.isArray(c?.messages)
        ? c.messages
            .slice(-MAX_AI_MESSAGES)
            .map((m: any, i: number) => sanitizeAiConversationMessageForSync(m, i))
            .filter(Boolean) as StoredMessage[]
        : [],
    }))
    .filter((c: Conversation) => Boolean(c.id))
    .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))
    .slice(0, MAX_AI_CONVERSATIONS);
}

export function mergeAiConversationLists(localConvos: any[], incomingConvos: any[]) {
  const byId = new Map<string, any>();
  for (const c of Array.isArray(localConvos) ? localConvos : []) {
    if (c?.id) byId.set(c.id, c);
  }
  const repaired: Conversation[] = [];
  for (const c of Array.isArray(incomingConvos) ? incomingConvos : []) {
    if (!c?.id) continue;
    const prev = byId.get(c.id);
    const mergedConvo = mergeConversationEntries(prev, c);
    byId.set(c.id, mergedConvo);
    if (prev && conversationRichnessScore(mergedConvo) > conversationRichnessScore(c)) {
      repaired.push(mergedConvo);
    }
  }
  const merged = Array.from(byId.values()).sort(
    (a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0),
  );
  return { merged, repaired };
}

export function mergeAiChatPatches(prev: any, next: any) {
  const prevObj = prev && typeof prev === 'object' ? prev : {};
  const nextObj = next && typeof next === 'object' ? next : {};
  const result: Record<string, any> = { ...prevObj };

  if (Array.isArray(nextObj.conversations)) {
    const { merged } = mergeAiConversationLists(prevObj.conversations || [], nextObj.conversations);
    result.conversations = merged;
  }
  if (typeof nextObj.userMemory === 'string') result.userMemory = nextObj.userMemory;
  if (typeof nextObj.aiName === 'string') result.aiName = nextObj.aiName;
  if (nextObj.detailChats && typeof nextObj.detailChats === 'object') {
    result.detailChats = mergeAiRecordByUpdatedAt(prevObj.detailChats, nextObj.detailChats, MAX_DETAIL_CHATS);
  }
  if (nextObj.detailVibes && typeof nextObj.detailVibes === 'object') {
    result.detailVibes = mergeAiRecordByUpdatedAt(prevObj.detailVibes, nextObj.detailVibes, MAX_DETAIL_VIBES);
  }
  return result;
}

export function sanitizeAiChatForSync(chatData: any) {
  if (!chatData || typeof chatData !== 'object') return undefined;
  const out: Record<string, any> = {};
  if (Array.isArray(chatData.conversations)) {
    out.conversations = sanitizeAiConversationsForSync(chatData.conversations);
  }
  if (typeof chatData.userMemory === 'string') {
    out.userMemory = chatData.userMemory.slice(0, 8000);
  }
  if (typeof chatData.aiName === 'string') {
    out.aiName = chatData.aiName.slice(0, 50) || 'Cine';
  }
  const detailChats = sanitizeDetailRecordForSync(chatData.detailChats, 'detailChats', MAX_DETAIL_CHATS);
  if (detailChats !== undefined) out.detailChats = detailChats;
  const detailVibes = sanitizeDetailRecordForSync(chatData.detailVibes, 'detailVibes', MAX_DETAIL_VIBES);
  if (detailVibes !== undefined) out.detailVibes = detailVibes;
  return Object.keys(out).length > 0 ? out : undefined;
}

