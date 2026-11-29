'use client';

// Shared hooks: live IndexedDB queries + hardware wedge-scanner key buffer (spec §4.1)
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/lib/db';
import type { Product } from '@/lib/types';

export function useProducts() {
  // NOTE: IndexedDB cannot index booleans, so filter on a full-table scan instead
  // of `where('isActive').equals(1)` (which silently returns nothing).
  return useLiveQuery(() => db.products.filter((p) => p.isActive).toArray(), [], undefined as Product[] | undefined);
}

export function useProductById(id: string | null) {
  return useLiveQuery(() => (id ? db.products.get(id) : Promise.resolve(undefined)), [id]);
}

export function useSettingsLive() {
  return useLiveQuery(() => db.settings.get('store'), []);
}

export function usePendingSyncCount() {
  return useLiveQuery(() => db.syncQueue.count(), [], 0);
}

/**
 * Hardware "keyboard wedge" scanners type the code + Enter. Global keydown buffer:
 * collect printable chars while no text field is focused, flush on Enter or after
 * 80 ms of silence, treat as a scan when length >= 6 (spec §4.1.2).
 */
export function useWedgeScanner(onScan: (code: string) => void) {
  const buf = useRef('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cb = useRef(onScan);

  useEffect(() => {
    cb.current = onScan;
  }, [onScan]);

  useEffect(() => {
    function isTextField(t: EventTarget | null): boolean {
      if (!(t instanceof HTMLElement)) return false;
      const tag = t.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
    }
    function flush() {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const code = buf.current;
      buf.current = '';
      if (code.length >= 6) cb.current(code);
    }
    function onKey(e: KeyboardEvent) {
      if (isTextField(e.target)) return;
      if (e.key === 'Enter') {
        if (buf.current.length > 0) flush();
        return;
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buf.current += e.key;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flush, 80);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
}

/** Track whether the app has any product + whether onboarding sheet was dismissed */
export function useOnboardingNeeded() {
  const products = useProducts();
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  useEffect(() => {
    // deferred: localStorage is an external system, read after mount
    const t = setTimeout(() => {
      setDismissed(window.localStorage.getItem('scanbill-onboarded') === '1');
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const loaded = products !== undefined && dismissed !== null;
  return {
    ready: loaded,
    needed: loaded && (products?.length ?? 0) === 0 && dismissed === false,
    dismiss: () => {
      window.localStorage.setItem('scanbill-onboarded', '1');
      setDismissed(true);
    },
  };
}

export function markOnboarded() {
  window.localStorage.setItem('scanbill-onboarded', '1');
}

export function isOnboarded(): boolean {
  if (typeof window === 'undefined') return true;
  return window.localStorage.getItem('scanbill-onboarded') === '1';
}
