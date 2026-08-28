import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { Icon, type IconName } from './icons';

/**
 * `danger` is the loud one — reserve it for a single consequential action a
 * screen is asking about. `danger-quiet` is for a remove that repeats down a
 * list, where the loud treatment would make deletion the most prominent thing
 * on the panel (apps/web/AGENTS.md, action hierarchy).
 */
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-quiet';

export function Button({
  children,
  className = '',
  disabled,
  icon,
  loading = false,
  variant = 'primary',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: IconName; loading?: boolean; variant?: ButtonVariant }) {
  return (
    <button aria-busy={loading || undefined} className={`button button--${variant} ${loading ? 'button--loading' : ''} ${className}`.trim()} disabled={disabled || loading} {...props}>
      {loading ? <span className="button__spinner" aria-hidden="true" /> : icon && <Icon name={icon} />}
      <span>{children}</span>
    </button>
  );
}

export function TextInput({
  error,
  id,
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { error?: ReactNode; label: ReactNode }) {
  const errorId = error && id ? `${id}-error` : undefined;
  return (
    <label className={`field ${error ? 'field--error' : ''}`} htmlFor={id}>
      <span className="field__label">{label}</span>
      <input aria-describedby={errorId} id={id} {...props} />
      {error && <InlineError id={errorId}>{error}</InlineError>}
    </label>
  );
}

export function Select({
  error,
  id,
  label,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { error?: ReactNode; label: ReactNode }) {
  const errorId = error && id ? `${id}-error` : undefined;
  return (
    <label className={`field ${error ? 'field--error' : ''}`} htmlFor={id}>
      <span className="field__label">{label}</span>
      <span className="select-wrap">
        <select aria-describedby={errorId} id={id} {...props}>{children}</select>
        <Icon name="chevron-down" />
      </span>
      {error && <InlineError id={errorId}>{error}</InlineError>}
    </label>
  );
}

export function Checkbox({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="checkbox">
      <input type="checkbox" {...props} />
      <span className="checkbox__mark" aria-hidden="true"><Icon name="check" size={14} /></span>
      <span>{label}</span>
    </label>
  );
}

const badgeClassByState = {
  DRAFT: 'badge--neutral',
  PROCESSING: 'badge--info',
  SUBMITTED: 'badge--info',
  UNDER_REVIEW: 'badge--info',
  RETURNED: 'badge--danger',
  APPROVED: 'badge--success',
  CANCELLED: 'badge--neutral',
} as const;

export function Badge({ state, children }: { state: keyof typeof badgeClassByState; children: ReactNode }) {
  return <span className={`badge ${badgeClassByState[state]}`}>{children}</span>;
}

export function Table({ caption, children }: { caption: ReactNode; children: ReactNode }) {
  return (
    <div className="table-wrap">
      <table>
        <caption>{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export function EmptyState({ title, description, icon = 'document', action, loading = false }: { title: ReactNode; description: ReactNode; icon?: IconName; action?: ReactNode; loading?: boolean }) {
  return (
    <div className={`empty-state ${loading ? 'empty-state--loading' : ''}`.trim()} role={loading ? 'status' : undefined}>
      <span className="empty-state__icon"><Icon name={loading ? 'clock' : icon} /></span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div className="empty-state__action">{action}</div>}
    </div>
  );
}

export function InlineError({ children, id }: { children: ReactNode; id?: string }) {
  return <span className="inline-error" id={id} role="alert"><Icon name="activity" size={15} />{children}</span>;
}

export function Toast({ children, onClose, closeLabel }: { children: ReactNode; onClose: () => void; closeLabel: string }) {
  return (
    <div className="toast" role="status" aria-live="polite">
      <Icon name="check" />
      <span>{children}</span>
      <button className="icon-button" onClick={onClose} aria-label={closeLabel} type="button"><Icon name="close" /></button>
    </div>
  );
}

export function Modal({ title, description, children, footer, onClose, closeLabel }: {
  title: ReactNode;
  description: ReactNode;
  children?: ReactNode;
  footer: ReactNode;
  onClose: () => void;
  closeLabel: string;
}) {
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section aria-describedby="modal-description" aria-labelledby="modal-title" aria-modal="true" className="modal" role="dialog">
        <div className="modal__header">
          <div>
            <h2 id="modal-title">{title}</h2>
            <p id="modal-description">{description}</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label={closeLabel} type="button"><Icon name="close" /></button>
        </div>
        {children && <div className="modal__body">{children}</div>}
        <div className="modal__footer">{footer}</div>
      </section>
    </div>
  );
}

export function TextArea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} />;
}
