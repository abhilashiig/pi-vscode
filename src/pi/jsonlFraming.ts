import { StringDecoder } from 'string_decoder';

/**
 * Strict LF-only UTF-8 JSONL parser conforming to earendil-works/pi RPC framing.
 *
 * Per Pi's RPC specification:
 * - Split records ONLY on LF (0x0A), stripping an optional preceding CR (0x0D).
 * - Never split on Unicode line/paragraph separators (U+2028 / U+2029),
 *   which Node.js `readline` splits on and which are valid inside JSON strings.
 */
export class JsonlStreamParser {
  private readonly decoder = new StringDecoder('utf8');
  private buffer = '';

  constructor(
    private readonly onRecord: (record: Record<string, unknown>) => void,
    private readonly onParseError?: (rawLine: string, error: Error) => void,
  ) {}

  push(chunk: Buffer | string): void {
    this.buffer += typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
    this.drain();
  }

  flush(): void {
    const trailing = this.decoder.end();
    if (trailing) {
      this.buffer += trailing;
    }
    this.drain();
    if (this.buffer.length > 0) {
      this.emitLine(this.buffer);
      this.buffer = '';
    }
  }

  reset(): void {
    this.buffer = '';
  }

  private drain(): void {
    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      let line = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (line.endsWith('\r')) {
        line = line.slice(0, -1);
      }
      this.emitLine(line);
      newlineIndex = this.buffer.indexOf('\n');
    }
  }

  private emitLine(line: string): void {
    const trimmed = line.trim();
    if (!trimmed) {
      return;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        this.onRecord(parsed as Record<string, unknown>);
      } else {
        this.onParseError?.(line, new Error('JSONL record is not a JSON object'));
      }
    } catch (err) {
      this.onParseError?.(line, err instanceof Error ? err : new Error(String(err)));
    }
  }
}

export function serializeJsonlRecord(record: unknown): string {
  return JSON.stringify(record) + '\n';
}
