import type { HaConnection } from './connection.ts';
import { HaError } from './errors.ts';
import type { AssistEvent, IntentResponseType, IntentTarget, ChatLogDelta } from './types.ts';

export interface AssistRunOptions {
  pipelineId?: string;
  /** Reuse to keep the agent's context; null starts a new conversation. */
  conversationId?: string | null;
  /** Text input: the run starts at the intent stage. */
  text?: string;
  /** Audio input: the run starts at speech-to-text; send 16-bit mono PCM with `sendAudio`. */
  audio?: { sampleRate: number };
  /** Also run text-to-speech. */
  tts?: boolean;
  /** Stop after this stage; `stt` gives a transcript only. Defaults to intent, or tts when `tts` is set. */
  endStage?: 'stt' | 'intent' | 'tts';
  /** Ties the run to an HA device (satellite context); usually omitted. */
  deviceId?: string;
  onEvent?: (event: AssistEvent, state: AssistRunState) => void;
}

export type AssistPhase = 'starting' | 'listening' | 'transcribing' | 'thinking' | 'responding' | 'speaking' | 'done' | 'error';

export interface ToolCallSummary {
  id: string | null;
  name: string;
  done: boolean;
  /** What the agent passed to the tool, as streamed. */
  args?: unknown;
  /** What the tool returned, as streamed (see `unwrapToolResult`). */
  result?: unknown;
}

export interface AssistRunState {
  phase: AssistPhase;
  pipelineId: string | null;
  language: string | null;
  /** What speech-to-text heard (audio runs). */
  heard: string | null;
  /** Assistant text, streamed as it arrives and replaced by the final speech when nothing streamed. */
  text: string;
  /** Reasoning the agent streamed before answering (HA 2025.9+), if any. */
  thinking: string;
  streamed: boolean;
  toolCalls: ToolCallSummary[];
  conversationId: string | null;
  continueConversation: boolean;
  responseType: IntentResponseType | null;
  success: IntentTarget[];
  failed: IntentTarget[];
  targets: IntentTarget[];
  errorCode: string | null;
  error: { code: string; message: string } | null;
  ttsUrl: string | null;
  ttsMimeType: string | null;
  processedLocally: boolean | null;
  agentId: string | null;
}

export function initialRunState(): AssistRunState {
  return {
    phase: 'starting',
    pipelineId: null,
    language: null,
    heard: null,
    text: '',
    thinking: '',
    streamed: false,
    toolCalls: [],
    conversationId: null,
    continueConversation: false,
    responseType: null,
    success: [],
    failed: [],
    targets: [],
    errorCode: null,
    error: null,
    ttsUrl: null,
    ttsMimeType: null,
    processedLocally: null,
    agentId: null,
  };
}

/**
 * Folds one pipeline event into the run state. Pure, so the exact behaviour for recorded event
 * logs is unit-tested.
 */
export function reduceAssistEvent(state: AssistRunState, event: AssistEvent): AssistRunState {
  switch (event.type) {
    case 'run-start':
      return {
        ...state,
        pipelineId: event.data.pipeline,
        language: event.data.language,
        conversationId: event.data.conversation_id ?? state.conversationId,
        ttsUrl: event.data.tts_output?.url ?? state.ttsUrl,
        ttsMimeType: event.data.tts_output?.mime_type ?? state.ttsMimeType,
        phase: event.data.runner_data.stt_binary_handler_id !== null ? 'listening' : 'thinking',
      };
    case 'stt-vad-end':
      return { ...state, phase: 'transcribing' };
    case 'stt-end':
      return { ...state, heard: event.data.stt_output.text, phase: 'thinking' };
    case 'intent-start':
      return { ...state, phase: 'thinking', conversationId: event.data.conversation_id ?? state.conversationId };
    case 'intent-progress':
      return event.data.chat_log_delta ? applyDelta(state, event.data.chat_log_delta) : state;
    case 'intent-end': {
      const output = event.data.intent_output;
      const response = output.response;
      const speech = response.speech.plain?.speech ?? response.speech.ssml?.speech ?? '';
      return {
        ...state,
        phase: 'responding',
        text: state.streamed && state.text.trim() ? state.text : speech,
        conversationId: output.conversation_id ?? state.conversationId,
        continueConversation: output.continue_conversation ?? false,
        responseType: response.response_type,
        success: response.data.success ?? [],
        failed: response.data.failed ?? [],
        targets: response.data.targets ?? [],
        errorCode: response.response_type === 'error' ? (response.data.code ?? null) : null,
        processedLocally: event.data.processed_locally ?? null,
        toolCalls: state.toolCalls.map((call) => ({ ...call, done: true })),
      };
    }
    case 'tts-start':
      return { ...state, phase: 'speaking' };
    case 'tts-end':
      return {
        ...state,
        ttsUrl: event.data.tts_output.url,
        ttsMimeType: event.data.tts_output.mime_type ?? state.ttsMimeType,
      };
    case 'run-end':
      return { ...state, phase: state.phase === 'error' ? 'error' : 'done' };
    case 'error':
      return { ...state, phase: 'error', error: { code: event.data.code, message: event.data.message } };
    default:
      return state;
  }
}

function applyDelta(state: AssistRunState, delta: ChatLogDelta): AssistRunState {
  let next = state;
  if (delta.agent_id && !state.agentId) next = { ...next, agentId: delta.agent_id };
  if (delta.role === 'assistant' && next.streamed && next.text.trim() && !next.text.endsWith('\n\n')) {
    // A new assistant message after tool calls: keep the earlier text, separated.
    next = { ...next, text: `${next.text}\n\n` };
  }
  if (delta.thinking_content) {
    next = { ...next, thinking: next.thinking + delta.thinking_content };
  }
  if (delta.content) {
    next = { ...next, text: next.text + delta.content, streamed: true, phase: 'responding' };
  }
  if (delta.tool_calls?.length) {
    next = {
      ...next,
      toolCalls: [
        ...next.toolCalls,
        ...delta.tool_calls.map((call) => ({
          id: call.id ?? null,
          name: call.tool_name,
          done: false,
          ...(call.tool_args === undefined ? {} : { args: call.tool_args }),
        })),
      ],
    };
  }
  if (delta.role === 'tool_result') {
    next = {
      ...next,
      toolCalls: next.toolCalls.map((call) =>
        call.id === (delta.tool_call_id ?? null) || (call.id === null && call.name === delta.tool_name)
          ? { ...call, done: true, ...(delta.tool_result === undefined ? {} : { result: delta.tool_result }) }
          : call,
      ),
    };
  }
  return next;
}

/** A running pipeline. Await `done` for the final state; audio runs feed `sendAudio`. */
export interface AssistRun {
  readonly done: Promise<AssistRunState>;
  readonly state: AssistRunState;
  sendAudio(pcm: Uint8Array): void;
  endAudio(): void;
  cancel(): void;
}

export async function runAssist(conn: HaConnection, options: AssistRunOptions): Promise<AssistRun> {
  if (!options.text && !options.audio) throw new HaError('protocol', 'Give text or audio');
  let state = initialRunState();
  let handlerId: number | null = null;
  let finished = false;
  let unsubscribe: ((options?: { cancel?: boolean }) => Promise<void>) | null = null;
  let settle!: { resolve: (state: AssistRunState) => void; reject: (error: HaError) => void };
  const done = new Promise<AssistRunState>((resolve, reject) => {
    settle = { resolve, reject };
  });
  // Callers may never await `done` (fire and forget); avoid an unhandled rejection.
  done.catch(() => undefined);

  const finish = (error?: HaError) => {
    if (finished) return;
    finished = true;
    // Cancelled: HA stops the run (the agent and its tool calls) when the subscription ends.
    void unsubscribe?.({ cancel: error?.kind === 'cancelled' });
    if (error) settle.reject(error);
    else settle.resolve(state);
  };

  const message: Record<string, unknown> = {
    type: 'assist_pipeline/run',
    start_stage: options.audio ? 'stt' : 'intent',
    end_stage: options.endStage ?? (options.tts ? 'tts' : 'intent'),
    input: options.audio ? { sample_rate: options.audio.sampleRate } : { text: options.text },
    conversation_id: options.conversationId ?? null,
  };
  if (options.pipelineId) message.pipeline = options.pipelineId;
  if (options.deviceId) message.device_id = options.deviceId;

  unsubscribe = await conn.subscribe<AssistEvent>(
    message,
    (event) => {
      if (finished) return;
      state = reduceAssistEvent(state, event);
      if (event.type === 'run-start') handlerId = event.data.runner_data.stt_binary_handler_id;
      options.onEvent?.(event, state);
      if (event.type === 'run-end') finish();
      else if (event.type === 'error') {
        // HA follows an error with run-end; finish now in case it does not.
        finish();
      }
    },
    {
      persistent: false,
      onEnd: (error) => finish(error),
    },
  );
  if (finished) void unsubscribe();

  return {
    done,
    get state() {
      return state;
    },
    sendAudio(pcm: Uint8Array) {
      if (finished || handlerId === null) return;
      const frame = new Uint8Array(pcm.length + 1);
      frame[0] = handlerId;
      frame.set(pcm, 1);
      conn.sendBinary(frame);
    },
    endAudio() {
      if (finished || handlerId === null) return;
      conn.sendBinary(new Uint8Array([handlerId]));
    },
    cancel() {
      if (handlerId !== null && !finished) {
        try {
          conn.sendBinary(new Uint8Array([handlerId]));
        } catch {
          // Not connected; nothing to stop.
        }
      }
      finish(new HaError('cancelled', 'Cancelled'));
    },
  };
}

/** True when the agent is HA's built-in sentence matcher rather than an LLM. */
export function isBuiltInAgent(conversationEngine: string | null | undefined): boolean {
  return (
    !conversationEngine ||
    conversationEngine === 'conversation.home_assistant' ||
    conversationEngine === 'homeassistant'
  );
}
