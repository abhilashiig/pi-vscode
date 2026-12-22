import * as fs from 'fs';
import * as path from 'path';
import { PiSessionSummary } from './types';

/**
 * Cleans up an LLM-generated session title (removes <think> blocks, quotes,
 * markdown symbols, extra lines, and trailing punctuation).
 */
export function sanitizeGeneratedSessionName(raw: string, maxLength = 60): string | null {
  if (!raw) {
    return null;
  }
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, ' ').trim();
  const firstLine = withoutThink
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!firstLine) {
    return null;
  }

  let cleaned = firstLine
    .replace(/^(?:title|session\s*name|name)\s*:\s*/i, '')
    .replace(/^["'`“”‘’#*\-\s]+/, '')
    .replace(/["'`“”‘’*.,;:!?\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || cleaned.length < 2) {
    return null;
  }

  if (cleaned.length > maxLength) {
    const sliced = cleaned.slice(0, maxLength - 1);
    const lastSpace = sliced.lastIndexOf(' ');
    cleaned = `${(lastSpace > maxLength * 0.5 ? sliced.slice(0, lastSpace) : sliced).replace(/[,:;.\s-]+$/, '')}…`;
  }

  return cleaned;
}

/**
 * Fallback heuristic session title generator when no model is selected or LLM naming fails.
 */
export function generateSessionNameFromPrompt(prompt: string, maxLength = 52): string {
  if (!prompt || !prompt.trim()) {
    return 'New Session';
  }

  let text = prompt
    // Strip fenced code blocks
    .replace(/```[\s\S]*?```/g, ' ')
    // Strip attached VS Code context headers
    .replace(/^Attached VS Code context:[\s\S]*?(?:\n\n|$)/i, ' ')
    .replace(/Context from `[^`]+`:\s*/gi, ' ')
    // Turn @path/to/file.ts into just file.ts
    .replace(/@([^\s]+)/g, (_, p: string) => path.basename(p))
    // Strip markdown formatting chars
    .replace(/[`*_#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // If the whole prompt was a slash command with arguments, format cleanly
  if (text.startsWith('/')) {
    const match = text.match(/^\/([^\s]+)(?:\s+(.*))?$/);
    if (match) {
      const cmd = match[1].replace(/^skill:/, '');
      const rest = (match[2] ?? '').trim();
      text = rest ? `${cmd}: ${rest}` : cmd;
    }
  }

  if (!text) {
    return 'Code Session';
  }

  // Take first sentence/line fragment if long
  const firstSentence = text.split(/(?<=[.!?])\s+|\n/)[0]?.trim() || text;
  let candidate = firstSentence.length >= 12 ? firstSentence : text;

  // Capitalize first letter
  candidate = candidate.charAt(0).toUpperCase() + candidate.slice(1);
  // Remove trailing punctuation clutter
  candidate = candidate.replace(/[,:;.\s]+$/, '');

  if (candidate.length <= maxLength) {
    return candidate || 'New Session';
  }

  const sliced = candidate.slice(0, maxLength - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = lastSpace > maxLength * 0.55 ? sliced.slice(0, lastSpace) : sliced;
  return `${trimmed.replace(/[,:;.\s-]+$/, '')}…`;
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    for (const part of content) {
      if (part && typeof part === 'object' && (part as { type?: string }).type === 'text') {
        const text = (part as { text?: string }).text;
        if (typeof text === 'string' && text.trim()) {
          return text;
        }
      }
    }
  }
  return '';
}

function parseSessionFile(filePath: string, currentWorkspace?: string): PiSessionSummary | null {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) {
      return null;
    }

    // Read up to first 64KB + last 16KB to find header, first user prompt, and latest session_info name quickly
    const fd = fs.openSync(filePath, 'r');
    let headText = '';
    let tailText = '';
    try {
      const headLen = Math.min(stat.size, 65536);
      const headBuf = Buffer.alloc(headLen);
      fs.readSync(fd, headBuf, 0, headLen, 0);
      headText = headBuf.toString('utf8');

      if (stat.size > 65536) {
        const tailLen = Math.min(stat.size - 65536, 16384);
        const tailBuf = Buffer.alloc(tailLen);
        fs.readSync(fd, tailBuf, 0, tailLen, stat.size - tailLen);
        tailText = tailBuf.toString('utf8');
      }
    } finally {
      fs.closeSync(fd);
    }

    const headLines = headText.split('\n');
    let id = path.basename(filePath, '.jsonl');
    let cwd: string | undefined;
    let timestamp = stat.mtime.toISOString();
    let name: string | undefined;
    let preview = '';
    let messageCount = 0;

    for (const line of headLines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      try {
        const rec = JSON.parse(trimmed) as Record<string, unknown>;
        if (rec.type === 'session') {
          if (typeof rec.id === 'string') {
            id = rec.id;
          }
          if (typeof rec.cwd === 'string') {
            cwd = rec.cwd;
          }
          if (typeof rec.timestamp === 'string') {
            timestamp = rec.timestamp;
          }
        } else if (rec.type === 'session_info' && typeof rec.name === 'string') {
          name = rec.name;
        } else if (rec.type === 'message') {
          messageCount++;
          const msg = rec.message as Record<string, unknown> | undefined;
          if (!preview && msg?.role === 'user') {
            let rawText = extractTextFromContent(msg.content);
            // If prompt was wrapped by /review-loop, surface the actual Task line in previews
            const taskMatch = rawText.match(/(?:^|\n)Task:\s*\n([\s\S]+)/);
            if (taskMatch) {
              rawText = taskMatch[1];
            }
            const text = rawText.replace(/\s+/g, ' ').trim();
            if (text) {
              preview = text.length > 100 ? `${text.slice(0, 97)}...` : text;
            }
          }
        }
      } catch {
        // truncated trailing line in buffer is expected
      }
    }

    if (tailText) {
      for (const line of tailText.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) {
          continue;
        }
        try {
          const rec = JSON.parse(trimmed) as Record<string, unknown>;
          if (rec.type === 'session_info' && typeof rec.name === 'string') {
            name = rec.name;
          }
        } catch {
          // ignore partial boundary line
        }
      }
    }

    const normalizedWs = currentWorkspace ? path.resolve(currentWorkspace).toLowerCase() : '';
    const normalizedCwd = cwd ? path.resolve(cwd).toLowerCase() : '';
    const isCurrentWorkspace = Boolean(normalizedWs && normalizedCwd && normalizedCwd === normalizedWs);

    return {
      id,
      filePath,
      name,
      cwd,
      timestamp,
      updatedAt: stat.mtimeMs,
      preview: preview || '(empty session)',
      messageCount,
      isCurrentWorkspace,
    };
  } catch {
    return null;
  }
}

export function listPiSessions(
  agentDir: string,
  customSessionDir?: string,
  currentWorkspace?: string,
  limit = 60,
): PiSessionSummary[] {
  const rootDir = customSessionDir?.trim() || path.join(agentDir, 'sessions');
  if (!fs.existsSync(rootDir)) {
    return [];
  }

  const files: string[] = [];
  const walk = (dir: string, depth = 0) => {
    if (depth > 3) {
      return;
    }
    try {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full, depth + 1);
        } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
          files.push(full);
        }
      }
    } catch {
      // ignore unreadable directories
    }
  };

  walk(rootDir);

  // Sort by mtime desc first so we only parse the newest N files
  const withStats = files
    .map((filePath) => {
      try {
        return { filePath, mtimeMs: fs.statSync(filePath).mtimeMs };
      } catch {
        return null;
      }
    })
    .filter((item): item is { filePath: string; mtimeMs: number } => item !== null)
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const sessions: PiSessionSummary[] = [];
  for (const item of withStats.slice(0, limit * 2)) {
    const parsed = parseSessionFile(item.filePath, currentWorkspace);
    if (parsed) {
      sessions.push(parsed);
    }
    if (sessions.length >= limit) {
      break;
    }
  }

  // Put current workspace sessions first, preserving recency inside each bucket
  sessions.sort((a, b) => {
    if (a.isCurrentWorkspace !== b.isCurrentWorkspace) {
      return a.isCurrentWorkspace ? -1 : 1;
    }
    return b.updatedAt - a.updatedAt;
  });

  return sessions;
}

export function deletePiSessionFile(filePath: string, agentDir: string, customSessionDir?: string): void {
  const rootDir = path.resolve(customSessionDir?.trim() || path.join(agentDir, 'sessions'));
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(rootDir + path.sep) || !resolved.endsWith('.jsonl')) {
    throw new Error('Refusing to delete file outside Pi session directory.');
  }
  if (fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }
}
