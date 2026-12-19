import type { HaConnection } from './connection.ts';
import { HaError } from './errors.ts';
import type {
  AreaEntry,
  CloudStatus,
  ConversationAgentInfo,
  HaConfig,
  HaState,
  HaUser,
  Json,
  PipelineList,
  AssistPipeline,
} from './types.ts';

/** Typed wrappers for every WebSocket command Mosaic Chat uses. UI code calls these, never raw messages. */

export function getConfig(conn: HaConnection): Promise<HaConfig> {
  return conn.command<HaConfig>({ type: 'get_config' });
}

export function getCurrentUser(conn: HaConnection): Promise<HaUser> {
  return conn.command<HaUser>({ type: 'auth/current_user' });
}

/** Nabu Casa status. Needs the cloud integration; resolves null when it is missing or not allowed. */
export async function getCloudStatus(conn: HaConnection): Promise<CloudStatus | null> {
  try {
    return await conn.command<CloudStatus>({ type: 'cloud/status' });
  } catch (error) {
    if (error instanceof HaError && (error.kind === 'unsupported' || error.kind === 'forbidden' || error.kind === 'command')) {
      return null;
    }
    throw error;
  }
}

export function listPipelines(conn: HaConnection): Promise<PipelineList> {
  return conn.command<PipelineList>({ type: 'assist_pipeline/pipeline/list' });
}

export function getPipeline(conn: HaConnection, pipelineId?: string): Promise<AssistPipeline> {
  return conn.command<AssistPipeline>({
    type: 'assist_pipeline/pipeline/get',
    ...(pipelineId ? { pipeline_id: pipelineId } : {}),
  });
}

export async function listConversationAgents(
  conn: HaConnection,
  language?: string,
): Promise<ConversationAgentInfo[]> {
  const result = await conn.command<{ agents: ConversationAgentInfo[] }>({
    type: 'conversation/agent/list',
    ...(language ? { language } : {}),
  });
  return result.agents;
}

export function getStates(conn: HaConnection): Promise<HaState[]> {
  return conn.command<HaState[]>({ type: 'get_states' });
}

export async function listAreas(conn: HaConnection): Promise<AreaEntry[]> {
  try {
    return await conn.command<AreaEntry[]>({ type: 'config/area_registry/list' });
  } catch (error) {
    if (error instanceof HaError && (error.kind === 'forbidden' || error.kind === 'unsupported')) return [];
    throw error;
  }
}

export interface CalendarEvent {
  summary: string;
  /** ISO date-time, or a date (`2026-10-16`) for an all-day event. */
  start: string;
  end: string;
  location: string | null;
  description: string | null;
}

/** A calendar's events between two times, through `calendar.get_events` (any user may call it). */
export async function getCalendarEvents(conn: HaConnection, entityId: string, start: Date, end: Date): Promise<CalendarEvent[]> {
  const result = await conn.command<{ response?: Record<string, { events?: Record<string, unknown>[] }> }>({
    type: 'call_service',
    domain: 'calendar',
    service: 'get_events',
    target: { entity_id: entityId },
    service_data: { start_date_time: start.toISOString(), end_date_time: end.toISOString() },
    return_response: true,
  });
  const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
  return (result.response?.[entityId]?.events ?? []).flatMap((e) => {
    const summary = text(e.summary);
    const from = text(e.start);
    if (!summary || !from) return [];
    return [{ summary, start: from, end: text(e.end) ?? from, location: text(e.location), description: text(e.description) }];
  });
}

/** An entity as the registry lists it for display: which device it belongs to and how it is shown. */
export interface RegistryEntity {
  entityId: string;
  deviceId: string | null;
  areaId: string | null;
  name: string | null;
  /** Configuration or diagnostic entities, which dashboards leave out by default. */
  category: string | null;
  hidden: boolean;
}

export interface RegistryDevice {
  id: string;
  name: string;
  /** The name the integration gave the device, before anyone renamed it. */
  originalName: string | null;
  areaId: string | null;
}

/** The entity registry in its compact display form (readable by non-admins). Empty when unavailable. */
export async function listRegistryEntities(conn: HaConnection): Promise<RegistryEntity[]> {
  let raw: { entity_categories?: Record<string, string>; entities?: Record<string, unknown>[] };
  try {
    raw = await conn.command({ type: 'config/entity_registry/list_for_display' });
  } catch (error) {
    if (error instanceof HaError && (error.kind === 'forbidden' || error.kind === 'unsupported')) return [];
    throw error;
  }
  const categories = raw.entity_categories ?? {};
  const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
  return (raw.entities ?? []).flatMap((e) => {
    const entityId = text(e.ei);
    if (!entityId) return [];
    const category = e.ec === undefined || e.ec === null ? null : (categories[String(e.ec)] ?? null);
    return [{ entityId, deviceId: text(e.di), areaId: text(e.ai), name: text(e.en), category, hidden: Boolean(e.hb) }];
  });
}

/** The device registry: ids, the names people see and areas. Empty when unavailable. */
export async function listRegistryDevices(conn: HaConnection): Promise<RegistryDevice[]> {
  let raw: Record<string, unknown>[];
  try {
    raw = await conn.command({ type: 'config/device_registry/list' });
  } catch (error) {
    if (error instanceof HaError && (error.kind === 'forbidden' || error.kind === 'unsupported')) return [];
    throw error;
  }
  return raw.flatMap((d) => {
    const name = (typeof d.name_by_user === 'string' && d.name_by_user) || (typeof d.name === 'string' && d.name) || '';
    if (typeof d.id !== 'string' || !name) return [];
    return [{ id: d.id, name, originalName: typeof d.name === 'string' && d.name ? d.name : null, areaId: typeof d.area_id === 'string' ? d.area_id : null }];
  });
}

/** The names of a domain's services ("mobile_app_kitchen_tablet" for `notify`). */
export async function listServiceNames(conn: HaConnection, domain: string): Promise<string[]> {
  const services = await conn.command<Record<string, Record<string, unknown>>>({ type: 'get_services' });
  return Object.keys(services[domain] ?? {});
}

export function callService(
  conn: HaConnection,
  domain: string,
  service: string,
  target: { entity_id: string | string[] },
  data: Record<string, unknown> = {},
): Promise<unknown> {
  return conn.command({ type: 'call_service', domain, service, service_data: data, target });
}

export interface EntityChange {
  /** Missing when only attributes changed. */
  state?: string;
  /** Full attributes for a new entity, or only the changed ones (merge them). */
  attributes?: Record<string, unknown>;
  /** Attribute names that were removed. */
  removed?: string[];
  /** True when this is the entity's full state rather than a diff. */
  full: boolean;
}

/** Subscribes to state changes of the given entities (HA's compressed state protocol). */
export function subscribeEntities(
  conn: HaConnection,
  entityIds: string[],
  onChange: (changes: Record<string, EntityChange>) => void,
): Promise<() => Promise<void>> {
  return conn.subscribe<{
    a?: Record<string, { s: string; a?: Record<string, unknown> }>;
    c?: Record<string, { '+'?: { s?: string; a?: Record<string, unknown> }; '-'?: { a?: string[] } }>;
  }>({ type: 'subscribe_entities', entity_ids: entityIds }, (event) => {
    const out: Record<string, EntityChange> = {};
    for (const [id, value] of Object.entries(event.a ?? {})) out[id] = { state: value.s, attributes: value.a ?? {}, full: true };
    for (const [id, value] of Object.entries(event.c ?? {})) {
      out[id] = { state: value['+']?.s, attributes: value['+']?.a, removed: value['-']?.a, full: false };
    }
    if (Object.keys(out).length) onChange(out);
  });
}

/** Numeric history of entities since `start`, for sparklines. */
export async function getHistory(
  conn: HaConnection,
  entityIds: string[],
  start: Date,
): Promise<Record<string, { value: number; at: number }[]>> {
  const result = await conn.command<Record<string, { s: string; lu: number }[]>>({
    type: 'history/history_during_period',
    start_time: start.toISOString(),
    entity_ids: entityIds,
    minimal_response: true,
    no_attributes: true,
    significant_changes_only: false,
  });
  const out: Record<string, { value: number; at: number }[]> = {};
  for (const [id, points] of Object.entries(result ?? {})) {
    out[id] = points
      .map((p) => ({ value: Number(p.s), at: p.lu * 1000 }))
      .filter((p) => Number.isFinite(p.value) && Number.isFinite(p.at));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Per-user storage (frontend user data)                               */
/* ------------------------------------------------------------------ */

export async function getUserData<T extends Json>(conn: HaConnection, key: string): Promise<T | null> {
  const result = await conn.command<{ value: T | null }>({ type: 'frontend/get_user_data', key });
  return result.value ?? null;
}

export async function setUserData(conn: HaConnection, key: string, value: Json): Promise<void> {
  await conn.command({ type: 'frontend/set_user_data', key, value }, 30_000);
}

/** Calls back with the current value at once, then on every change from any session of this user. */
export function subscribeUserData<T extends Json>(
  conn: HaConnection,
  key: string,
  onValue: (value: T | null) => void,
): Promise<() => Promise<void>> {
  return conn.subscribe<{ value: T | null }>({ type: 'frontend/subscribe_user_data', key }, (event) =>
    onValue(event.value ?? null),
  );
}

export interface HaNotification {
  id: string;
  title: string | null;
  message: string;
  /** ISO time HA created it. */
  createdAt: string;
}

/**
 * Home Assistant's notifications (the bell in its sidebar): the current ones at once, then each one
 * added or updated. Removals are not reported here; a shown notification stays in the chat.
 */
export function subscribeNotifications(conn: HaConnection, onNotifications: (notifications: HaNotification[]) => void): Promise<() => Promise<void>> {
  return conn.subscribe<{ type?: string; notifications?: Record<string, Record<string, unknown>> }>(
    { type: 'persistent_notification/subscribe' },
    (event) => {
      if (event.type === 'removed' || !event.notifications) return;
      const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);
      const list = Object.entries(event.notifications).flatMap(([key, n]) => {
        const message = text(n.message);
        if (!message) return [];
        return [{ id: text(n.notification_id) ?? key, title: text(n.title), message, createdAt: text(n.created_at) ?? new Date().toISOString() }];
      });
      if (list.length) onNotifications(list);
    },
  );
}

/* ------------------------------------------------------------------ */
/* Weather and to-do lists                                             */
/* ------------------------------------------------------------------ */

export interface ForecastDay {
  datetime: string;
  condition?: string;
  temperature?: number;
  templow?: number;
  precipitation_probability?: number;
}

/** Live forecast of a weather entity (HA 2023.9+). */
export function subscribeForecast(
  conn: HaConnection,
  entityId: string,
  type: 'daily' | 'hourly' | 'twice_daily',
  onForecast: (forecast: ForecastDay[]) => void,
): Promise<() => Promise<void>> {
  return conn.subscribe<{ type: string; forecast: ForecastDay[] | null }>(
    { type: 'weather/subscribe_forecast', entity_id: entityId, forecast_type: type },
    (event) => onForecast(event.forecast ?? []),
  );
}

export interface TodoItem {
  uid: string;
  summary: string;
  status: 'needs_action' | 'completed';
  due?: string | null;
  description?: string | null;
}

/** Live items of a to-do list entity. */
export function subscribeTodoItems(
  conn: HaConnection,
  entityId: string,
  onItems: (items: TodoItem[]) => void,
): Promise<() => Promise<void>> {
  return conn.subscribe<{ items: TodoItem[] }>({ type: 'todo/item/subscribe', entity_id: entityId }, (event) =>
    onItems(event.items ?? []),
  );
}

export interface WakeWordInfo {
  id: string;
  name: string;
}

/** The wake words a wake word engine entity (openWakeWord, microWakeWord add-ons…) can hear. */
export async function wakeWordInfo(conn: HaConnection, entityId: string): Promise<WakeWordInfo[]> {
  const result = await conn.command<{ wake_words: WakeWordInfo[] }>({ type: 'wake_word/info', entity_id: entityId });
  return result.wake_words ?? [];
}

export interface SatelliteConfiguration {
  active_wake_words: string[];
  available_wake_words: { id: string; wake_word: string; trained_languages?: string[] }[];
  max_active_wake_words?: number;
}

/** A voice satellite's wake word settings (assist_satellite devices, HA 2024.12+). */
export function satelliteConfiguration(conn: HaConnection, entityId: string): Promise<SatelliteConfiguration> {
  return conn.command<SatelliteConfiguration>({ type: 'assist_satellite/get_configuration', entity_id: entityId });
}
