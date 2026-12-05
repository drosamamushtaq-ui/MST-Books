import React, { useLayoutEffect, useRef } from 'react';
import { formatIndianNumberString, sanitizeAmountString } from '../utils/format.ts';

export interface AmountInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> {
  value: string;
  onValueChange: (cleanValue: string) => void;
  allowDecimal?: boolean;
}

function countNonCommas(str: string): number {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] !== ',') count++;
  }
  return count;
}

function findCaretIndexForNonCommas(formatted: string, targetNonCommas: number): number {
  if (targetNonCommas <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (formatted[i] !== ',') {
      seen++;
      if (seen >= targetNonCommas) {
        return i + 1;
      }
    }
  }
  return formatted.length;
}

export const AmountInput: React.FC<AmountInputProps> = ({
  value,
  onValueChange,
  allowDecimal = true,
  onKeyDown,
  inputMode = 'decimal',
  autoComplete = 'off',
  ...rest
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const pendingNonCommaCaretRef = useRef<number | null>(null);

  const cleanStored = sanitizeAmountString(value, allowDecimal);
  const displayValue = formatIndianNumberString(cleanStored);

  useLayoutEffect(() => {
    if (pendingNonCommaCaretRef.current === null) return;
    const el = inputRef.current;
    const target = pendingNonCommaCaretRef.current;
    pendingNonCommaCaretRef.current = null;
    if (el && document.activeElement === el) {
      const nextPos = findCaretIndexForNonCommas(displayValue, target);
      try {
        el.setSelectionRange(nextPos, nextPos);
      } catch {
        // Ignore selection errors on unsupported input environments
      }
    }
  }, [displayValue]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawInput = e.target.value;
    const selStart = e.target.selectionStart ?? rawInput.length;
    const rawBeforeCaret = rawInput.slice(0, selStart);
    const cleanBeforeCaret = sanitizeAmountString(rawBeforeCaret, allowDecimal);
    pendingNonCommaCaretRef.current = countNonCommas(cleanBeforeCaret);

    const cleanNext = sanitizeAmountString(rawInput, allowDecimal);
    onValueChange(cleanNext);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;

    if (
      e.key === 'Backspace' &&
      start !== null &&
      end !== null &&
      start === end &&
      start > 0 &&
      displayValue[start - 1] === ','
    ) {
      e.preventDefault();
      const nonCommasBefore = countNonCommas(displayValue.slice(0, start - 1));
      if (nonCommasBefore > 0) {
        const cleanCurrent = sanitizeAmountString(displayValue, allowDecimal);
        const removeIdx = nonCommasBefore - 1;
        const nextClean = cleanCurrent.slice(0, removeIdx) + cleanCurrent.slice(removeIdx + 1);
        pendingNonCommaCaretRef.current = nonCommasBefore - 1;
        onValueChange(nextClean);
      } else {
        pendingNonCommaCaretRef.current = 0;
      }
      return;
    }

    if (
      e.key === 'Delete' &&
      start !== null &&
      end !== null &&
      start === end &&
      start < displayValue.length &&
      displayValue[start] === ','
    ) {
      e.preventDefault();
      const nonCommasBefore = countNonCommas(displayValue.slice(0, start));
      const cleanCurrent = sanitizeAmountString(displayValue, allowDecimal);
      if (nonCommasBefore < cleanCurrent.length) {
        const nextClean =
          cleanCurrent.slice(0, nonCommasBefore) + cleanCurrent.slice(nonCommasBefore + 1);
        pendingNonCommaCaretRef.current = nonCommasBefore;
        onValueChange(nextClean);
      }
      return;
    }

    onKeyDown?.(e);
  };

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode={inputMode}
      autoComplete={autoComplete}
      value={displayValue}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      {...rest}
    />
  );
};
