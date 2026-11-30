import { useState } from 'react';
import {
  ArrowUpRight,
  Braces,
  Check,
  FileText,
  MailPlus,
  RotateCcw,
  CornerUpLeft,
} from 'lucide-react';
import { labels, tokens, type Kind, type Template } from '../lib/templates';

export function Selector({
  kind,
  onChange,
}: {
  kind: Kind;
  onChange: (k: Kind) => void;
}) {
  return (
    <div className="choices" role="group" aria-label="Email template">
      {(['cold', 'followup'] as const).map((k) => {
        const Icon = k === 'cold' ? MailPlus : CornerUpLeft;
        return (
          <button
            type="button"
            key={k}
            aria-pressed={k === kind}
            onClick={() => onChange(k)}
            className={'choice ' + (k === kind ? 'active' : '')}
          >
            <span className="choice-icon">
              <Icon size={20} />
            </span>
            <span>
              <strong>{labels[k]}</strong>
              <small>
                {k === 'cold'
                  ? 'Start a conversation'
                  : 'Check in after applying'}
              </small>
            </span>
            <span className="radio">
              {k === kind && <Check size={11} strokeWidth={3} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
export function TemplateInputs({
  value,
  change,
}: {
  value: Template;
  change: (v: Template) => void;
}) {
  return (
    <div className="stack">
      <label>
        Subject template
        <input
          required
          maxLength={250}
          value={value.subject}
          onChange={(e) => change({ ...value, subject: e.target.value })}
        />
      </label>
      <label>
        Body template
        <textarea
          rows={13}
          required
          maxLength={12000}
          value={value.body}
          onChange={(e) => change({ ...value, body: e.target.value })}
        />
      </label>
      <details>
        <summary>
          <Braces size={15} /> Available placeholders
        </summary>
        <div className="tokens">
          {tokens.map((t) => (
            <code key={t}>{'{{' + t + '}}'}</code>
          ))}
        </div>
      </details>
    </div>
  );
}
export function Editor({
  original,
  kind,
  saved,
  save,
  busy,
}: {
  kind: Kind;
  original: Template;
  saved: Template;
  save: (t: Template) => void;
  busy: boolean;
}) {
  const [value, setValue] = useState(saved);
  return (
    <form
      className="panel editor"
      onSubmit={(e) => {
        e.preventDefault();
        save(value);
      }}
    >
      <div className="panel-title">
        <FileText />
        <h2>{labels[kind]} template</h2>
      </div>
      <TemplateInputs value={value} change={setValue} />
      <div className="actions">
        <button
          type="button"
          className="secondary"
          onClick={() => setValue(original)}
        >
          <RotateCcw size={15} /> Restore default text
        </button>
        <button className="primary" disabled={busy}>
          Save template <ArrowUpRight size={15} />
        </button>
      </div>
    </form>
  );
}
