import React, { useEffect, useRef, useState } from 'react';

export interface DraftInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string | number;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onValueChange?: (nextValue: string) => void;
  transformValue?: (raw: string) => string;
}

/**
 * Controlled input with a local-draft buffer while focused.
 * Prevents live simulator ticks, debounced server sync echoes, or storage listeners
 * from overwriting or chopping the last character while the operator is actively typing.
 */
export const DraftInput = React.forwardRef<HTMLInputElement, DraftInputProps>(function DraftInput(
  {
    value,
    onChange,
    onValueChange,
    transformValue,
    onFocus,
    onBlur,
    onKeyDown,
    autoComplete = 'off',
    spellCheck = false,
    autoCorrect = 'off',
    autoCapitalize = 'off',
    ...rest
  },
  forwardedRef,
) {
  const externalString = value === undefined || value === null ? '' : String(value);
  const [draft, setDraft] = useState<string>(externalString);
  const isFocusedRef = useRef(false);
  const lastCommittedRef = useRef<string>(externalString);

  useEffect(() => {
    if (!isFocusedRef.current) {
      setDraft(externalString);
      lastCommittedRef.current = externalString;
      return;
    }
    // If parent explicitly cleared the field (e.g. form reset after submit), accept the clear
    if (externalString === '' && lastCommittedRef.current !== '') {
      setDraft('');
      lastCommittedRef.current = '';
    }
  }, [externalString]);

  const emitValue = (nextVal: string, syntheticEvent?: React.ChangeEvent<HTMLInputElement>) => {
    lastCommittedRef.current = nextVal;
    if (onValueChange) {
      onValueChange(nextVal);
    }
    if (onChange) {
      if (syntheticEvent) {
        if (syntheticEvent.target.value !== nextVal) {
          const cloned = {
            ...syntheticEvent,
            target: { ...syntheticEvent.target, value: nextVal },
            currentTarget: { ...syntheticEvent.currentTarget, value: nextVal },
          } as React.ChangeEvent<HTMLInputElement>;
          onChange(cloned);
        } else {
          onChange(syntheticEvent);
        }
      } else {
        const fakeEvent = {
          target: { value: nextVal },
          currentTarget: { value: nextVal },
        } as unknown as React.ChangeEvent<HTMLInputElement>;
        onChange(fakeEvent);
      }
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = true;
    setDraft(externalString);
    onFocus?.(e);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const nextVal = transformValue ? transformValue(raw) : raw;
    setDraft(nextVal);
    emitValue(nextVal, e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    isFocusedRef.current = false;
    if (draft !== externalString) {
      emitValue(draft);
    }
    onBlur?.(e);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (draft !== externalString) {
        emitValue(draft);
      }
    }
    onKeyDown?.(e);
  };

  return (
    <input
      ref={forwardedRef}
      autoComplete={autoComplete}
      spellCheck={spellCheck}
      autoCorrect={autoCorrect}
      autoCapitalize={autoCapitalize}
      {...rest}
      value={draft}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
    />
  );
});
