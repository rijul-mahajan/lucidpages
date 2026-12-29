import { ChevronDown } from "lucide-react";
import type { ButtonHTMLAttributes, InputHTMLAttributes, SelectHTMLAttributes } from "react";
import { useEffect, useId, useRef, useState } from "react";

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  /** Which edge the tooltip lines up with, for buttons near the side of the window. */
  align?: "start" | "center" | "end";
}

export function IconButton({ label, align = "center", ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      className="icon-button"
      aria-label={label}
      data-tip={label}
      data-align={align}
      {...props}
    />
  );
}

interface SegmentedProps<T extends string> {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  names?: Partial<Record<T, string>>;
  disabled?: boolean;
}

export function Segmented<T extends string>(props: SegmentedProps<T>) {
  const { label, options, value, onChange, names, disabled } = props;
  const group = useId();
  const style = { "--count": options.length, "--index": options.indexOf(value) };
  return (
    <fieldset disabled={disabled}>
      <legend className="sr-only">{label}</legend>
      <div className="segmented" style={style as React.CSSProperties}>
        {options.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name={group}
              checked={option === value}
              onChange={() => onChange(option)}
            />
            {names?.[option] ?? option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface DropdownProps<T extends string> extends Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  "value" | "onChange" | "children" | "multiple" | "size"
> {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  /** Labels for options that shouldn't show their own value. */
  names?: Partial<Record<T, string>>;
}

/**
 * Put it in a `<label>`, or pass `aria-label`. It is a real select, so the browser handles the
 * keyboard, typing to find an option, screen readers and where the list fits.
 */
export function Dropdown<T extends string>(props: DropdownProps<T>) {
  const { options, value, onChange, names, ...rest } = props;
  return (
    <span className="dropdown">
      <select
        className="select"
        {...rest}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {names?.[option] ?? option}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden="true" />
    </span>
  );
}

interface TextFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement & HTMLTextAreaElement>,
  "value" | "onChange" | "onBlur"
> {
  as?: "input" | "textarea";
  value: string;
  onCommit: (value: string) => void;
}

/** Keeps typing local and saves shortly after it stops, so storage never fights the caret. */
export function TextField({ as: Tag = "input", value, onCommit, ...props }: TextFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void }>(null);

  const flush = () => {
    if (!pending.current) return;
    clearTimeout(pending.current.timer);
    pending.current.save();
    pending.current = null;
  };
  // Save what was typed even if the field disappears straight away.
  useEffect(() => flush, []);

  return (
    <Tag
      className="input"
      {...props}
      value={draft ?? value}
      onChange={(event) => {
        const next = event.target.value;
        setDraft(next);
        if (pending.current) clearTimeout(pending.current.timer);
        pending.current = { timer: setTimeout(flush, 400), save: () => onCommit(next) };
      }}
      onBlur={() => {
        flush();
        setDraft(null);
      }}
    />
  );
}

interface ConfirmProps {
  open: boolean;
  title: string;
  body: string;
  action: string;
  onConfirm: () => void;
  onClose: () => void;
}

export function Confirm({ open, title, body, action, onConfirm, onClose }: ConfirmProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <h2 id={titleId}>{title}</h2>
      <p>{body}</p>
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="button danger"
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          {action}
        </button>
      </div>
    </dialog>
  );
}
