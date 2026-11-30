import { Eye, Paperclip, PencilLine, Mail, X } from 'lucide-react';
import type { Template } from '../lib/templates';
export function Preview({
  sender,
  message,
  to,
  from,
  file,
  editing,
  onEdit,
}: {
  sender: string;
  message: Template;
  to: string;
  from: string | null;
  file: string | null;
  editing: boolean;
  onEdit: () => void;
}) {
  return (
    <section className="preview" aria-label="Email preview">
      <header>
        <span>
          <Eye size={18} /> Live preview
        </span>
        <button
          type="button"
          className="edit"
          aria-expanded={editing}
          onClick={onEdit}
        >
          {editing ? <X size={14} /> : <PencilLine size={14} />}{' '}
          {editing ? 'Close editor' : 'Edit draft'}
        </button>
      </header>
      <div className="paper">
        <div className="paper-head">
          <div className="avatar">{sender.slice(0, 1).toUpperCase()}</div>
          <div>
            <strong>{sender}</strong>
            <small>{from || 'Sender'}</small>
          </div>
          <Mail className="paper-mail" size={17} />
        </div>
        <div className="to">
          <span>To</span> {to || 'Recipient email'}
        </div>
        <h3>{message.subject}</h3>
        <div className="letter">{message.body}</div>
        {file && (
          <div className="chip">
            <Paperclip size={14} />
            {file}
          </div>
        )}
      </div>
    </section>
  );
}
