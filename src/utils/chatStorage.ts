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

export function mergeAiChatPatches(prev: any, next: any) {
  const prevObj = prev && typeof prev === 'object' ? prev : {};
  const nextObj = next && typeof next === 'object' ? next : {};
  const result: Record<string, any> = { ...prevObj };

  if (Array.isArray(nextObj.conversations)) {
    const byId = new Map<string, any>();
    for (const c of Array.isArray(prevObj.conversations) ? prevObj.conversations : []) {
      if (c?.id) byId.set(c.id, c);
    }
    for (const c of nextObj.conversations) {
      if (!c?.id) continue;
      const existing = byId.get(c.id);
      if (!existing || Number(c.updatedAt || 0) >= Number(existing.updatedAt || 0)) {
        byId.set(c.id, c);
      }
    }
    result.conversations = Array.from(byId.values()).sort(
      (a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0),
    );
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
    out.conversations = chatData.conversations.slice(0, 60).map((c: any) => ({
      id: String(c.id || '').slice(0, 64),
      title: String(c.title || '').slice(0, 100),
      updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : Date.now(),
      messages: Array.isArray(c.messages)
        ? c.messages.slice(-120).map((m: any) => ({
            id: m.id,
            role: m.role === 'assistant' || m.role === 'model' ? 'assistant' : 'user',
            text: String(m.text || '').slice(0, 4000),
            timestamp: m.timestamp || Date.now(),
          }))
        : [],
    }));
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

