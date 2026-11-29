import { useEffect, useRef } from 'react';
import { Paperclip, Send, X } from 'lucide-react';
import type { Draft } from '../lib/templates';
export type Reviewed = {
  id: string;
  draft: Draft & { applied: boolean };
  attachment: string;
};
export function Review({
  review,
  from,
  busy,
  close,
  confirm,
}: {
  review: Reviewed;
  from: string;
  busy: boolean;
  close: () => void;
  confirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="review-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="dialog-head">
        <h2 id="review-title">Review email</h2>
        <button
          autoFocus
          type="button"
          className="icon-btn"
          aria-label="Close review"
          disabled={busy}
          onClick={close}
        >
          <X size={18} />
        </button>
      </div>
      <section
        className="dialog-content"
        tabIndex={0}
        aria-label="Email to confirm"
      >
        <dl>
          <dt>From</dt>
          <dd>{from}</dd>
          <dt>To</dt>
          <dd>{review.draft.recipient}</dd>
        </dl>
        <h3>{review.draft.subject}</h3>
        <div className="letter">{review.draft.body}</div>
        <div className="chip">
          <Paperclip size={15} />
          {review.attachment}
        </div>
      </section>
      <div className="actions">
        <button className="secondary" disabled={busy} onClick={close}>
          Back to draft
        </button>
        <button className="primary" disabled={busy} onClick={confirm}>
          <Send size={16} />
          {busy ? 'Sending…' : 'Confirm and send'}
        </button>
      </div>
    </dialog>
  );
}
