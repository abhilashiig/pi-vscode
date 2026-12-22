import { describe, expect, it } from 'vitest';
import { JsonlStreamParser, serializeJsonlRecord } from '../src/pi/jsonlFraming';

describe('JsonlStreamParser', () => {
  it('parses LF and CRLF framed JSON records across chunk boundaries', () => {
    const records: Record<string, unknown>[] = [];
    const errors: string[] = [];
    const parser = new JsonlStreamParser(
      (r) => records.push(r),
      (line) => errors.push(line),
    );

    parser.push('{"type":"agent_start"}\r\n{"type":"mess');
    parser.push('age_update","delta":"hello"}\n');
    parser.flush();

    expect(errors).toEqual([]);
    expect(records).toEqual([
      { type: 'agent_start' },
      { type: 'message_update', delta: 'hello' },
    ]);
  });

  it('does NOT split on Unicode U+2028 / U+2029 inside JSON strings', () => {
    const records: Record<string, unknown>[] = [];
    const errors: string[] = [];
    const parser = new JsonlStreamParser(
      (r) => records.push(r),
      (line) => errors.push(line),
    );

    const payload = { type: 'text_delta', delta: 'line1\u2028line2\u2029line3' };
    parser.push(serializeJsonlRecord(payload));
    parser.flush();

    expect(errors).toEqual([]);
    expect(records).toEqual([payload]);
  });

  it('reports malformed lines without breaking subsequent valid records', () => {
    const records: Record<string, unknown>[] = [];
    const errors: string[] = [];
    const parser = new JsonlStreamParser(
      (r) => records.push(r),
      (line) => errors.push(line),
    );

    parser.push('not-json\n{"type":"ok"}\n');
    parser.flush();

    expect(errors).toEqual(['not-json']);
    expect(records).toEqual([{ type: 'ok' }]);
  });
});
