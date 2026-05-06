import { Check, ChevronDown } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';

export type SignalSelectTone =
  | 'amber'
  | 'cyan'
  | 'green'
  | 'hot'
  | 'muted'
  | 'red'
  | 'violet';

export interface SignalSelectOption {
  label: string;
  value: string;
  iconUrl?: string;
  tone?: SignalSelectTone;
  hint?: string;
}

interface SignalSelectProps {
  id: string;
  label: string;
  options: SignalSelectOption[];
  value: string;
  onChange: (value: string) => void;
}

export function SignalSelect({
  id,
  label,
  onChange,
  options,
  value,
}: SignalSelectProps) {
  const [open, setOpen] = useState(false);
  const selectedOption = options.find((option) => option.value === value) ?? options[0];
  const menuId = `${id}-menu`;

  function handleButtonKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setOpen(true);
    }

    if (event.key === 'Escape') {
      setOpen(false);
    }
  }

  function handleOptionKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    optionIndex: number,
  ) {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;

    event.preventDefault();
    const nextIndex =
      event.key === 'ArrowDown'
        ? Math.min(optionIndex + 1, options.length - 1)
        : Math.max(optionIndex - 1, 0);
    const nextOption = document.querySelector<HTMLButtonElement>(
      `[data-signal-select-option="${id}-${nextIndex}"]`,
    );
    nextOption?.focus();
  }

  return (
    <div
      className="filter-field signal-select-field"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
    >
      <label className="signal-select-label" htmlFor={id}>
        <span>{label}</span>
      </label>
      <select
        className="deck-select deck-select--native"
        id={id}
        onChange={(event) => onChange(event.target.value)}
        tabIndex={-1}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <button
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-labelledby={`${id}-visible-label`}
        className="signal-select-trigger"
        onClick={() => setOpen((current) => !current)}
        onKeyDown={handleButtonKeyDown}
        type="button"
      >
        {selectedOption?.iconUrl ? (
          <img
            alt=""
            aria-hidden="true"
            className="signal-select-logo"
            loading="lazy"
            referrerPolicy="no-referrer"
            src={selectedOption.iconUrl}
          />
        ) : (
          <span
            aria-hidden="true"
            className={`signal-select-dot signal-select-dot--${selectedOption?.tone ?? 'muted'}`}
          />
        )}
        <span className="signal-select-trigger__text" id={`${id}-visible-label`}>
          {selectedOption?.label ?? '未选择'}
        </span>
        <ChevronDown aria-hidden="true" className="signal-select-chevron" size={18} />
      </button>
      {open ? (
        <div className="signal-select-menu" id={menuId} role="listbox">
          {options.map((option, optionIndex) => {
            const selected = option.value === value;

            return (
              <button
                aria-selected={selected}
                className={`signal-select-option${selected ? ' signal-select-option--selected' : ''}`}
                data-signal-select-option={`${id}-${optionIndex}`}
                key={option.value}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                onKeyDown={(event) => handleOptionKeyDown(event, optionIndex)}
                role="option"
                type="button"
              >
                {option.iconUrl ? (
                  <img
                    alt=""
                    aria-hidden="true"
                    className="signal-select-logo"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    src={option.iconUrl}
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className={`signal-select-dot signal-select-dot--${option.tone ?? 'muted'}`}
                  />
                )}
                <span className="signal-select-option__copy">
                  <span>{option.label}</span>
                  {option.hint ? <small>{option.hint}</small> : null}
                </span>
                {selected ? <Check aria-hidden="true" size={17} /> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
