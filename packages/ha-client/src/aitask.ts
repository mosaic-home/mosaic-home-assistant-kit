import type { HaConnection } from './connection.ts';
import { HaError } from './errors.ts';
import { parseJsonBody, type HttpTransport } from './http.ts';
import type { HaState } from './types.ts';

/** AI Task entity features (HA's AITaskEntityFeature). */
const GENERATE_DATA = 1;
const SUPPORT_ATTACHMENTS = 2;

export interface AiTaskEntity {
  entityId: string;
  name: string;
}

/**
 * The person's AI Task entities that can look at pictures (generate data with attachments; HA
 * 2025.8+). Empty when there are none, which hides the feature.
 */
export function imageAiTasks(states: readonly HaState[]): AiTaskEntity[] {
  return states
    .filter((s) => s.entity_id.startsWith('ai_task.') && s.state !== 'unavailable')
    .filter((s) => {
      const features = Number(s.attributes.supported_features ?? 0);
      return (features & GENERATE_DATA) !== 0 && (features & SUPPORT_ATTACHMENTS) !== 0;
    })
    .map((s) => ({ entityId: s.entity_id, name: s.attributes.friendly_name?.trim() || s.entity_id }));
}

/** The person's AI Task entities that can write text (generate data). */
export function textAiTasks(states: readonly HaState[]): AiTaskEntity[] {
  return states
    .filter((s) => s.entity_id.startsWith('ai_task.') && s.state !== 'unavailable')
    .filter((s) => (Number(s.attributes.supported_features ?? 0) & GENERATE_DATA) !== 0)
    .map((s) => ({ entityId: s.entity_id, name: s.attributes.friendly_name?.trim() || s.entity_id }));
}

export interface MediaAttachment {
  media_content_id: string;
  media_content_type: string;
}

/** A camera's current picture, taken by HA itself: nothing is uploaded. */
export function cameraAttachment(cameraEntityId: string): MediaAttachment {
  return { media_content_id: `media-source://camera/${cameraEntityId}`, media_content_type: 'image/jpeg' };
}

/**
 * Runs `ai_task.generate_data` and returns its text answer. The task does not see any chat; the
 * instructions must say everything.
 */
export async function askAiTask(
  conn: HaConnection,
  options: { entityId: string; instructions: string; attachments?: MediaAttachment[]; taskName?: string },
): Promise<string> {
  const result = await conn.command<{ response?: { data?: unknown } }>({
    type: 'call_service',
    domain: 'ai_task',
    service: 'generate_data',
    service_data: {
      task_name: options.taskName ?? 'Mosaic Chat picture question',
      entity_id: options.entityId,
      instructions: options.instructions,
      ...(options.attachments?.length ? { attachments: options.attachments } : {}),
    },
    return_response: true,
  });
  const data = result.response?.data;
  if (typeof data === 'string') return data.trim();
  if (data === undefined || data === null) throw new HaError('protocol', 'The AI task gave no answer');
  return JSON.stringify(data);
}

/** Where uploaded pictures go: the root of HA's local media (the person's own media folder). */
const UPLOAD_TARGET = 'media-source://media_source/local';

/**
 * Puts a picture from the phone into HA's local media so an AI task can read it, and returns its
 * attachment. HA only lets admins upload; others get `forbidden`. Remove it with
 * {@link removeUploadedMedia} once answered.
 */
export async function uploadPicture(
  http: HttpTransport,
  baseUrl: string,
  accessToken: string,
  picture: { name: string; mime: string; base64: string },
): Promise<MediaAttachment> {
  const response = await http({
    method: 'POST',
    url: `${baseUrl}/api/media_source/local_source/upload`,
    headers: { Authorization: `Bearer ${accessToken}` },
    multipart: { fields: { media_content_id: UPLOAD_TARGET }, file: { field: 'file', ...picture } },
    timeoutMs: 60_000,
  });
  if (response.status === 401 || response.status === 403) {
    throw new HaError('forbidden', 'Only Home Assistant admins can send photos from the phone');
  }
  if (response.status === 413) throw new HaError('command', 'The photo is too large for Home Assistant');
  if (response.status !== 200) throw new HaError('command', `Home Assistant could not take the photo (HTTP ${response.status})`);
  const id = parseJsonBody<{ media_content_id?: string }>(response).media_content_id;
  if (!id) throw new HaError('protocol', 'No media id returned');
  return { media_content_id: id, media_content_type: picture.mime };
}

export async function removeUploadedMedia(conn: HaConnection, mediaContentId: string): Promise<void> {
  await conn.command({ type: 'media_source/local_source/remove', media_content_id: mediaContentId });
}

/** HA's preferred AI Task for data ("AI suggestions" in its settings); null when unset or older HA. */
export async function preferredAiTask(conn: HaConnection): Promise<string | null> {
  try {
    const prefs = await conn.command<{ gen_data_entity_id?: string | null }>({ type: 'ai_task/preferences/get' });
    return prefs.gen_data_entity_id ?? null;
  } catch {
    return null;
  }
}
