/** Wire types for the Home Assistant WebSocket and REST APIs used by Mosaic Chat. */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export interface HaConfig {
  location_name: string;
  version: string;
  language?: string;
  country?: string | null;
  time_zone: string;
  internal_url: string | null;
  external_url: string | null;
  components: string[];
  state?: string;
  unit_system?: Record<string, string>;
}

export interface HaUser {
  id: string;
  name: string;
  is_owner: boolean;
  is_admin: boolean;
  credentials?: { auth_provider_type: string; auth_provider_id: string | null }[];
  mfa_modules?: { id: string; name: string; enabled: boolean }[];
}

export interface CloudStatus {
  logged_in: boolean;
  cloud?: string;
  remote_domain?: string | null;
  remote_enabled?: boolean;
  remote_connected?: boolean;
  remote_certificate_status?: string | null;
}

export interface AssistPipeline {
  id: string;
  name: string;
  language: string;
  conversation_engine: string;
  conversation_language: string | null;
  stt_engine: string | null;
  stt_language: string | null;
  tts_engine: string | null;
  tts_language: string | null;
  tts_voice: string | null;
  wake_word_entity?: string | null;
  wake_word_id?: string | null;
  prefer_local_intents?: boolean;
}

export interface PipelineList {
  pipelines: AssistPipeline[];
  preferred_pipeline: string | null;
}

export interface ConversationAgentInfo {
  id: string;
  name: string;
  supported_languages: string[] | '*';
}

export interface HaState {
  entity_id: string;
  state: string;
  attributes: { friendly_name?: string; icon?: string; unit_of_measurement?: string; device_class?: string } & Record<
    string,
    unknown
  >;
  last_changed: string;
  last_updated: string;
}

export interface AreaEntry {
  area_id: string;
  name: string;
  icon?: string | null;
}

/* ------------------------------------------------------------------ */
/* Assist pipeline run                                                 */
/* ------------------------------------------------------------------ */

export type AssistStage = 'wake_word' | 'stt' | 'intent' | 'tts';

export type IntentResponseType = 'action_done' | 'query_answer' | 'error';

export interface IntentTarget {
  type: 'area' | 'domain' | 'device_class' | 'device' | 'entity' | 'custom' | 'floor' | string;
  name: string;
  id: string | null;
}

export interface IntentResponse {
  speech: {
    plain?: { speech: string; extra_data: unknown };
    ssml?: { speech: string; extra_data: unknown };
  };
  card?: Record<string, unknown>;
  language: string;
  response_type: IntentResponseType;
  data: {
    targets?: IntentTarget[];
    success?: IntentTarget[];
    failed?: IntentTarget[];
    code?: string;
  };
}

export interface IntentOutput {
  response: IntentResponse;
  conversation_id: string | null;
  continue_conversation?: boolean;
}

export interface ChatLogDelta {
  role?: 'assistant' | 'tool_result' | 'user' | 'system';
  content?: string;
  thinking_content?: string;
  tool_calls?: { id?: string; tool_name: string; tool_args?: unknown }[];
  tool_call_id?: string;
  tool_name?: string;
  tool_result?: unknown;
  agent_id?: string;
}

export interface TtsOutput {
  media_id?: string;
  url: string;
  mime_type?: string;
  token?: string;
  stream_response?: boolean;
}

export type AssistEvent =
  | {
      type: 'run-start';
      data: {
        pipeline: string;
        language: string;
        conversation_id?: string;
        runner_data: { stt_binary_handler_id: number | null; timeout: number };
        tts_output?: TtsOutput;
      };
    }
  | { type: 'run-end'; data: null }
  | { type: 'stt-start'; data: { engine: string; metadata: Record<string, unknown> } }
  | { type: 'stt-vad-start'; data: { timestamp: number } }
  | { type: 'stt-vad-end'; data: { timestamp: number } }
  | { type: 'stt-end'; data: { stt_output: { text: string } } }
  | {
      type: 'intent-start';
      data: { engine: string; language: string; intent_input: string; conversation_id: string | null };
    }
  | { type: 'intent-progress'; data: { chat_log_delta?: ChatLogDelta; tts_start_streaming?: boolean } }
  | { type: 'intent-end'; data: { intent_output: IntentOutput; processed_locally?: boolean } }
  | { type: 'tts-start'; data: { engine: string; language: string; voice: string | null; tts_input: string } }
  | { type: 'tts-end'; data: { tts_output: TtsOutput } }
  | { type: 'wake_word-start' | 'wake_word-end'; data: Record<string, unknown> }
  | { type: 'error'; data: { code: string; message: string } };

export type AssistEventType = AssistEvent['type'];
