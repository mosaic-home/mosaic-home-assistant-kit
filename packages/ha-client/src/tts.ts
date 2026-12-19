import { HaError } from './errors.ts';
import { parseJsonBody, type HttpTransport } from './http.ts';
import type { AssistPipeline } from './types.ts';

/**
 * Asks HA to speak `text` with the pipeline's text-to-speech settings and returns the audio URL
 * (relative to the base URL). Used to read out an earlier reply on request.
 */
export async function getTtsUrl(
  http: HttpTransport,
  baseUrl: string,
  accessToken: string,
  pipeline: Pick<AssistPipeline, 'tts_engine' | 'tts_language' | 'tts_voice' | 'language'>,
  text: string,
): Promise<string> {
  if (!pipeline.tts_engine) throw new HaError('unsupported', 'This assistant has no text-to-speech');
  const response = await http({
    method: 'POST',
    url: `${baseUrl}/api/tts_get_url`,
    headers: { Authorization: `Bearer ${accessToken}` },
    json: {
      engine_id: pipeline.tts_engine,
      message: text,
      language: pipeline.tts_language ?? pipeline.language,
      ...(pipeline.tts_voice ? { options: { voice: pipeline.tts_voice } } : {}),
    },
  });
  if (response.status === 401) throw new HaError('auth', 'Not authorised');
  if (response.status !== 200) throw new HaError('command', `Text-to-speech failed (HTTP ${response.status})`);
  const body = parseJsonBody<{ url?: string; path?: string }>(response);
  const url = body.path ?? body.url;
  if (!url) throw new HaError('protocol', 'No audio URL returned');
  return url;
}
