'use client';

import { useEffect, useState } from 'react';

import { Input } from '@/components/ui/fields';
import { formatCalendarDate, maskCalendarDate, parseCalendarDate } from '@/lib/format';

export function DateInput({
  id,
  name,
  value,
  defaultValue = '',
  onChange,
  onActivate,
  disabled,
  className,
}: {
  id: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (iso: string) => void;
  onActivate?: () => void;
  disabled?: boolean;
  className?: string;
}): React.ReactNode {
  const controlled = value !== undefined;
  const [text, setText] = useState(() => formatCalendarDate(value ?? defaultValue));
  const [iso, setIso] = useState(() => parseCalendarDate(formatCalendarDate(value ?? defaultValue)) ?? '');

  useEffect(() => {
    if (!controlled) return;
    const next = formatCalendarDate(value);
    setText(next);
    setIso(parseCalendarDate(next) ?? '');
  }, [controlled, value]);

  return (
    <>
      {name ? <input type="hidden" name={name} value={iso} /> : null}
      <Input
        id={id}
        name={name ? `${name}Text` : undefined}
        inputMode="numeric"
        placeholder="DD/MM/AAAA"
        maxLength={10}
        disabled={disabled}
        className={className}
        value={text}
        onFocus={() => onActivate?.()}
        onClick={() => onActivate?.()}
        aria-invalid={text.length === 10 && !iso ? true : undefined}
        onChange={(event) => {
          const masked = maskCalendarDate(event.target.value);
          const nextIso = parseCalendarDate(masked) ?? '';
          setText(masked);
          setIso(nextIso);
          if (onChange && (masked === '' || nextIso)) onChange(nextIso);
        }}
        onBlur={() => {
          if (!controlled || parseCalendarDate(text)) return;
          const next = formatCalendarDate(value);
          setText(next);
          setIso(parseCalendarDate(next) ?? '');
        }}
      />
    </>
  );
}
