import { afterEach, describe, expect, it } from 'vitest';
import { HaConnection } from '../../src/connection.ts';
import { initialRunState, isBuiltInAgent, reduceAssistEvent, runAssist } from '../../src/assist.ts';
import { unwrapToolResult } from '../../src/toolresult.ts';
import type { AssistEvent } from '../../src/types.ts';
import { FakeServer } from './fake-socket.ts';

const intentEnd = (speech: string, extra: Record<string, unknown> = {}): AssistEvent => ({
  type: 'intent-end',
  data: {
    intent_output: {
      response: {
        speech: { plain: { speech, extra_data: null } },
        language: 'en',
        response_type: 'action_done',
        data: {
          targets: [],
          success: [{ type: 'entity', name: 'Kitchen Light', id: 'light.kitchen' }],
          failed: [],
        },
        ...extra,
      },
      conversation_id: 'conv-1',
      continue_conversation: false,
    },
  },
});

describe('reduceAssistEvent', () => {
  it('uses the final speech when nothing streamed (built-in agent)', () => {
    let state = initialRunState();
    state = reduceAssistEvent(state, {
      type: 'run-start',
      data: { pipeline: 'p1', language: 'en', runner_data: { stt_binary_handler_id: null, timeout: 300 } },
    });
    expect(state.phase).toBe('thinking');
    state = reduceAssistEvent(state, intentEnd('Turned on the light'));
    expect(state.text).toBe('Turned on the light');
    expect(state.success[0]?.id).toBe('light.kitchen');
    expect(state.conversationId).toBe('conv-1');
    state = reduceAssistEvent(state, { type: 'run-end', data: null });
    expect(state.phase).toBe('done');
  });

  it('accumulates streamed deltas and keeps them over the final speech', () => {
    let state = initialRunState();
    const deltas: AssistEvent[] = [
      { type: 'intent-progress', data: { chat_log_delta: { role: 'assistant' } } },
      { type: 'intent-progress', data: { chat_log_delta: { content: '# Hi' } } },
      { type: 'intent-progress', data: { chat_log_delta: { content: '\n- one' } } },
    ];
    for (const event of deltas) state = reduceAssistEvent(state, event);
    expect(state.text).toBe('# Hi\n- one');
    expect(state.phase).toBe('responding');
    state = reduceAssistEvent(state, intentEnd('# Hi\n- one'));
    expect(state.text).toBe('# Hi\n- one');
  });

  it('tracks tool calls and separates assistant messages around them', () => {
    let state = initialRunState();
    const events: AssistEvent[] = [
      { type: 'intent-progress', data: { chat_log_delta: { role: 'assistant', content: 'Checking.' } } },
      { type: 'intent-progress', data: { chat_log_delta: { tool_calls: [{ id: 't1', tool_name: 'HassTurnOn' }] } } },
      { type: 'intent-progress', data: { chat_log_delta: { role: 'tool_result', tool_call_id: 't1', tool_name: 'HassTurnOn' } } },
      { type: 'intent-progress', data: { chat_log_delta: { role: 'assistant', content: 'Done.' } } },
    ];
    for (const event of events) state = reduceAssistEvent(state, event);
    expect(state.text).toBe('Checking.\n\nDone.');
    expect(state.toolCalls).toEqual([{ id: 't1', name: 'HassTurnOn', done: true }]);
  });

  it('keeps what tools were given and returned', () => {
    let state = initialRunState();
    const result = { content: [{ type: 'text', text: '{"items":[1,2]}' }] };
    const events: AssistEvent[] = [
      { type: 'intent-progress', data: { chat_log_delta: { tool_calls: [{ id: 't1', tool_name: 'headlines', tool_args: { topic: 'local' } }] } } },
      { type: 'intent-progress', data: { chat_log_delta: { role: 'tool_result', tool_call_id: 't1', tool_name: 'headlines', tool_result: result } } },
    ];
    for (const event of events) state = reduceAssistEvent(state, event);
    expect(state.toolCalls).toEqual([{ id: 't1', name: 'headlines', done: true, args: { topic: 'local' }, result }]);
    expect(unwrapToolResult(state.toolCalls[0]!.result)).toEqual({ items: [1, 2] });
  });

  it('unwraps tool results', () => {
    expect(unwrapToolResult({ result: 'Live Context: …' })).toBe('Live Context: …');
    expect(unwrapToolResult({ content: [{ type: 'text', text: 'plain words' }] })).toBe('plain words');
    expect(unwrapToolResult({ content: [], structuredContent: { a: 1 } })).toEqual({ a: 1 });
    expect(unwrapToolResult('{"broken": ')).toBe('{"broken": ');
    expect(unwrapToolResult({ success: true, result: 1 })).toEqual({ success: true, result: 1 });
  });

  it('records pipeline errors', () => {
    let state = initialRunState();
    state = reduceAssistEvent(state, { type: 'error', data: { code: 'stt-no-text-recognized', message: 'No text' } });
    state = reduceAssistEvent(state, { type: 'run-end', data: null });
    expect(state.phase).toBe('error');
    expect(state.error?.code).toBe('stt-no-text-recognized');
  });
});

describe('runAssist', () => {
  let conn: HaConnection | null = null;
  afterEach(() => conn?.stop());

  it('runs a text pipeline end to end', async () => {
    const server = new FakeServer();
    server.on('assist_pipeline/run', (msg, socket) => {
      expect(msg.start_stage).toBe('intent');
      expect(msg.input).toEqual({ text: 'hello' });
      socket.result(msg.id, null);
      socket.event(msg.id, {
        type: 'run-start',
        data: { pipeline: 'p', language: 'en', runner_data: { stt_binary_handler_id: null, timeout: 300 } },
      });
      socket.event(msg.id, intentEnd('Hi there'));
      socket.event(msg.id, { type: 'run-end', data: null });
    });
    conn = new HaConnection({ resolveUrl: async () => 'http://x:8123', accessToken: async () => 'good', socketFactory: server.factory });
    conn.start();
    const run = await runAssist(conn, { text: 'hello', conversationId: null });
    const state = await run.done;
    expect(state.text).toBe('Hi there');
    expect(state.phase).toBe('done');
  });

  it('frames audio with the handler id and ends with an empty frame', async () => {
    const server = new FakeServer();
    server.on('assist_pipeline/run', (msg, socket) => {
      socket.result(msg.id, null);
      socket.event(msg.id, {
        type: 'run-start',
        data: { pipeline: 'p', language: 'en', runner_data: { stt_binary_handler_id: 7, timeout: 300 } },
      });
    });
    conn = new HaConnection({ resolveUrl: async () => 'http://x:8123', accessToken: async () => 'good', socketFactory: server.factory });
    conn.start();
    const run = await runAssist(conn, { audio: { sampleRate: 16000 } });
    run.sendAudio(new Uint8Array([1, 2]));
    run.endAudio();
    expect([...server.last.binary[0]!]).toEqual([7, 1, 2]);
    expect([...server.last.binary[1]!]).toEqual([7]);
    run.cancel();
    await expect(run.done).rejects.toMatchObject({ kind: 'cancelled' });
  });

  it('fails the run when the connection drops mid-way', async () => {
    const server = new FakeServer();
    server.on('assist_pipeline/run', (msg, socket) => socket.result(msg.id, null));
    conn = new HaConnection({ resolveUrl: async () => 'http://x:8123', accessToken: async () => 'good', socketFactory: server.factory });
    conn.start();
    const run = await runAssist(conn, { text: 'hi' });
    server.last.drop();
    await expect(run.done).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('isBuiltInAgent', () => {
  it('recognises the built-in agent ids', () => {
    expect(isBuiltInAgent('conversation.home_assistant')).toBe(true);
    expect(isBuiltInAgent('homeassistant')).toBe(true);
    expect(isBuiltInAgent('conversation.openai')).toBe(false);
  });
});

describe('thinking deltas', () => {
  it('collects reasoning separately from the reply', () => {
    let state = initialRunState();
    state = reduceAssistEvent(state, { type: 'intent-progress', data: { chat_log_delta: { role: 'assistant', thinking_content: 'Hmm, ' } } });
    state = reduceAssistEvent(state, { type: 'intent-progress', data: { chat_log_delta: { thinking_content: 'lights.' } } });
    state = reduceAssistEvent(state, { type: 'intent-progress', data: { chat_log_delta: { content: 'Done.' } } });
    expect(state.thinking).toBe('Hmm, lights.');
    expect(state.text).toBe('Done.');
  });
});
