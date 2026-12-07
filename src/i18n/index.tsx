import React, { createContext, useContext, useMemo, useState } from 'react';
import { es, type SpanishDictionary } from './es';

export type SupportedLocale = 'es';

interface I18nContextValue {
  locale: SupportedLocale;
  setLocale: (locale: SupportedLocale) => void;
  t: SpanishDictionary;
}

const DICTIONARIES: Record<SupportedLocale, SpanishDictionary> = {
  es,
};

const I18nContext = createContext<I18nContextValue | undefined>(undefined);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<SupportedLocale>('es');

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: DICTIONARIES[locale],
    }),
    [locale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n debe utilizarse dentro de I18nProvider.');
  }
  return ctx;
}
