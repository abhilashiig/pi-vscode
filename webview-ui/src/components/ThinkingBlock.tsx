import React, { useState } from 'react';
import { Brain, ChevronDown, ChevronRight } from 'lucide-react';

interface ThinkingBlockProps {
  thinking: string;
  isStreaming?: boolean;
  redacted?: boolean;
}

export const ThinkingBlock: React.FC<ThinkingBlockProps> = ({ thinking, isStreaming, redacted }) => {
  const [expanded, setExpanded] = useState(false);

  if (!thinking && !redacted) {
    return null;
  }

  const label = redacted
    ? 'Encrypted reasoning block'
    : isStreaming
      ? 'Thinking...'
      : `Thought (${thinking.trim().split(/\s+/).length} words)`;

  return (
    <div className="pi-thinking">
      <button
        type="button"
        className="pi-thinking-header"
        onClick={() => setExpanded((v) => !v)}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Brain size={13} className={isStreaming ? 'pi-spin' : undefined} />
          <span>{label}</span>
        </span>
        {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {expanded && (
        <div className="pi-thinking-body">
          {redacted ? 'Provider returned a redacted/encrypted thinking signature.' : thinking}
        </div>
      )}
    </div>
  );
};
