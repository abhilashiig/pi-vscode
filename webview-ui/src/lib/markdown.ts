import { marked } from 'marked';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const renderer = new marked.Renderer();

renderer.code = ({ text, lang }) => {
  const safeLang = escapeHtml((lang || '').trim().split(/\s+/)[0] || 'text');
  const encoded = encodeURIComponent(text);
  return `<div class="pi-code-block">
    <div class="pi-code-header">
      <span class="pi-code-lang">${safeLang}</span>
      <div class="pi-code-actions">
        <button class="pi-code-btn" data-action="copy" data-code="${encoded}" title="Copy code">Copy</button>
        <button class="pi-code-btn" data-action="insert" data-code="${encoded}" title="Insert into active editor">Insert</button>
      </div>
    </div>
    <pre><code>${escapeHtml(text)}</code></pre>
  </div>`;
};

renderer.codespan = ({ text }) => {
  const trimmed = text.trim();
  // Make file paths like src/foo.ts or src/foo.ts:42 clickable to open in VS Code
  const fileMatch = trimmed.match(/^([a-zA-Z0-9_./~@-]+\.[a-zA-Z0-9]{1,8})(?::(\d+))?(?:-\d+)?$/);
  if (fileMatch && !trimmed.startsWith('http')) {
    const filePath = escapeHtml(fileMatch[1]);
    const line = fileMatch[2] ? escapeHtml(fileMatch[2]) : '';
    return `<code class="pi-file-link" data-open-file="${filePath}" data-open-line="${line}" title="Open ${filePath} in VS Code">${escapeHtml(text)}</code>`;
  }
  return `<code>${escapeHtml(text)}</code>`;
};

renderer.html = ({ text }) => {
  // Neutralize raw HTML from model output to prevent XSS inside webview
  return escapeHtml(text);
};

marked.use({
  gfm: true,
  breaks: true,
  renderer,
});

export function renderMarkdown(markdown: string): string {
  if (!markdown) {
    return '';
  }
  try {
    return marked.parse(markdown, { async: false }) as string;
  } catch {
    return `<pre>${escapeHtml(markdown)}</pre>`;
  }
}
