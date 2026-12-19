/**
 * The data inside a streamed tool result, whatever wrapped it on the way.
 *
 * Tools from an MCP server reach the app as `{ content: [{ type: 'text', text }] }`, usually with
 * JSON inside the text; HA's own tools answer `{ result: ... }` or plain objects. This peels those
 * layers and parses JSON text, so callers see the tool's own data. Text that is not JSON stays text.
 */
export function unwrapToolResult(value: unknown, depth = 0): unknown {
  if (depth > 4) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^[[{]/.test(trimmed)) return value;
    try {
      return unwrapToolResult(JSON.parse(trimmed), depth + 1);
    } catch {
      return value;
    }
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (Array.isArray(record.content) && keys.every((k) => k === 'content' || k === 'isError' || k === 'structuredContent')) {
    if (record.structuredContent !== undefined) return unwrapToolResult(record.structuredContent, depth + 1);
    const texts = record.content
      .filter((part): part is { type: string; text: string } => isTextPart(part))
      .map((part) => part.text);
    if (texts.length === 1) return unwrapToolResult(texts[0], depth + 1);
    return texts.map((text) => unwrapToolResult(text, depth + 1));
  }
  if (keys.length === 1 && keys[0] === 'result') return unwrapToolResult(record.result, depth + 1);
  return value;
}

function isTextPart(part: unknown): part is { type: string; text: string } {
  return (
    typeof part === 'object' &&
    part !== null &&
    (part as { type?: unknown }).type === 'text' &&
    typeof (part as { text?: unknown }).text === 'string'
  );
}
