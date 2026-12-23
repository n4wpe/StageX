import React, { useEffect, useState } from 'react';

export interface AdminSubNavItem<T extends string = string> {
  id: T;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  badge?: string | number;
  testId?: string;
  accent?: 'cyan' | 'amber';
}

const SUBNAV_CHANGE_EVENT = 'stagex:subnav-change';

export function navigatePersistedSubTab(pageKey: string, nextTab: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`stagex_subnav_${pageKey}`, nextTab);
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(
    new CustomEvent<{ pageKey: string; nextTab: string }>(SUBNAV_CHANGE_EVENT, {
      detail: { pageKey, nextTab },
    }),
  );
}

export function usePersistedSubTab<T extends string>(
  pageKey: string,
  validIds: readonly T[],
  defaultId: T,
  initialOverride?: T,
): [T, (next: T) => void] {
  const storageKey = `stagex_subnav_${pageKey}`;

  const [activeTab, setActiveTabState] = useState<T>(() => {
    if (initialOverride && validIds.includes(initialOverride)) {
      return initialOverride;
    }
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem(storageKey) as T | null;
        if (stored && validIds.includes(stored)) {
          return stored;
        }
      } catch {
        // ignore storage errors
      }
    }
    return defaultId;
  });

  useEffect(() => {
    if (initialOverride && validIds.includes(initialOverride)) {
      setActiveTabState(initialOverride);
    }
  }, [initialOverride, validIds]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ pageKey?: string; nextTab?: string }>).detail;
      if (detail?.pageKey === pageKey && detail.nextTab && validIds.includes(detail.nextTab as T)) {
        setActiveTabState(detail.nextTab as T);
      }
    };
    window.addEventListener(SUBNAV_CHANGE_EVENT, handleEvent);
    return () => window.removeEventListener(SUBNAV_CHANGE_EVENT, handleEvent);
  }, [pageKey, validIds]);

  const setActiveTab = (next: T) => {
    setActiveTabState(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(storageKey, next);
      } catch {
        // ignore storage errors
      }
    }
  };

  return [activeTab, setActiveTab];
}

interface AdminSubNavProps<T extends string> {
  pageKey: string;
  items: ReadonlyArray<AdminSubNavItem<T>>;
  activeId: T;
  onChange: (next: T) => void;
  rightSlot?: React.ReactNode;
  maxWidthClass?: string;
}

export function AdminSubNav<T extends string>({
  pageKey,
  items,
  activeId,
  onChange,
  rightSlot,
  maxWidthClass = 'max-w-[1440px]',
}: AdminSubNavProps<T>) {
  return (
    <div
      data-testid={`admin-subnav-${pageKey}`}
      className="sticky top-0 z-40 bg-white/95 backdrop-blur-xs border-b border-slate-200/80"
    >
      <div
        className={`${maxWidthClass} mx-auto px-6 h-11 flex items-center justify-between gap-4`}
      >
        <nav
          aria-label={`${pageKey} control sections`}
          className="flex items-center gap-5 h-full overflow-x-auto no-scrollbar"
        >
          {items.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                data-testid={item.testId ?? `subnav-${pageKey}-${item.id}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onChange(item.id)}
                className={`relative h-full inline-flex items-center gap-1.5 text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'font-semibold text-[#0F172A]'
                    : 'font-medium text-slate-500 hover:text-[#0F172A]'
                }`}
              >
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge !== '' && (
                  <span className="text-[11px] font-mono-tabular tabular-nums text-slate-400">
                    {item.badge}
                  </span>
                )}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#0F172A]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {rightSlot && (
          <div className="flex items-center gap-2.5 shrink-0">{rightSlot}</div>
        )}
      </div>
    </div>
  );
}
