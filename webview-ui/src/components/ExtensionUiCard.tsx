import React, { useEffect, useState } from 'react';
import { Puzzle, X } from 'lucide-react';
import { ExtensionUiDialogRequest, ExtensionUiResponse } from '../lib/vscode';

interface ExtensionUiCardProps {
  request: ExtensionUiDialogRequest;
  onRespond: (response: ExtensionUiResponse) => void;
}

export const ExtensionUiCard: React.FC<ExtensionUiCardProps> = ({ request, onRespond }) => {
  const [textValue, setTextValue] = useState(request.method === 'editor' ? request.prefill ?? '' : '');

  useEffect(() => {
    setTextValue(request.method === 'editor' ? request.prefill ?? '' : '');
  }, [request]);

  const cancel = () => onRespond({ type: 'extension_ui_response', id: request.id, cancelled: true });

  return (
    <div className="pi-ext-dialog">
      <div className="pi-ext-dialog-title">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Puzzle size={14} style={{ color: 'var(--pi-focus)' }} />
          <span>{request.title}</span>
        </span>
        <button type="button" className="pi-icon-btn" onClick={cancel} title="Dismiss / Cancel">
          <X size={13} />
        </button>
      </div>

      {request.method === 'select' && (
        <div className="pi-ext-options">
          {request.options.map((opt) => (
            <button
              key={opt}
              type="button"
              className="pi-ext-option-btn"
              onClick={() => onRespond({ type: 'extension_ui_response', id: request.id, value: opt })}
            >
              {opt}
            </button>
          ))}
        </div>
      )}

      {request.method === 'confirm' && (
        <>
          {request.message && <div className="pi-card-sub" style={{ whiteSpace: 'pre-wrap' }}>{request.message}</div>}
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="pi-btn"
              onClick={() => onRespond({ type: 'extension_ui_response', id: request.id, confirmed: false })}
            >
              Decline
            </button>
            <button
              type="button"
              className="pi-btn primary"
              onClick={() => onRespond({ type: 'extension_ui_response', id: request.id, confirmed: true })}
            >
              Confirm
            </button>
          </div>
        </>
      )}

      {request.method === 'input' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onRespond({ type: 'extension_ui_response', id: request.id, value: textValue });
          }}
          style={{ display: 'flex', gap: 6 }}
        >
          <input
            className="pi-input"
            autoFocus
            value={textValue}
            onChange={(e) => setTextValue(e.target.value)}
            placeholder={request.placeholder ?? 'Enter value...'}
          />
          <button type="submit" className="pi-btn primary">
            Submit
          </button>
        </form>
      )}

      {request.method === 'editor' && (
        <>
          <textarea
            className="pi-textarea"
            rows={6}
            autoFocus
            value={textValue}
            onChange={(e) => setTextValue(e.target.value)}
            style={{ fontFamily: 'var(--pi-mono)', fontSize: 12 }}
          />
          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
            <button type="button" className="pi-btn" onClick={cancel}>
              Cancel
            </button>
            <button
              type="button"
              className="pi-btn primary"
              onClick={() => onRespond({ type: 'extension_ui_response', id: request.id, value: textValue })}
            >
              Save &amp; Continue
            </button>
          </div>
        </>
      )}
    </div>
  );
};
