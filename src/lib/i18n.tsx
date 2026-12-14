/* oxlint-disable react/only-export-components */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import baseEs, { type Dictionary as BaseDictionary } from '@/locales/es';
import baseEn from '@/locales/en';
import { authEs, authEn, type AuthDictionary } from '@/locales/auth';
import { adminEs, adminEn, type AdminDictionary } from '@/locales/admin';
import { mediaEs, mediaEn, type MediaDictionary } from '@/locales/media';
import { assistantEs, assistantEn, type AssistantDictionary } from '@/locales/assistant';
import { pack12Es, pack12En, type Pack12Dictionary } from '@/locales/pack12';
import { pack13Es, pack13En, type Pack13Dictionary } from '@/locales/pack13';
import { studioEs, studioEn, type StudioDictionary } from '@/locales/studio';
import { pack16Es, pack16En, type Pack16Dictionary } from '@/locales/pack16';
import { pack17Es, pack17En, type Pack17Dictionary } from '@/locales/pack17';
import { pack18Es, pack18En, type Pack18Dictionary } from '@/locales/pack18';
import { pack19Es, pack19En, type Pack19Dictionary } from '@/locales/pack19';
import { pack20Es, pack20En, type Pack20Dictionary } from '@/locales/pack20';
import { pack21Es, pack21En, type Pack21Dictionary } from '@/locales/pack21';
import { pack22Es, pack22En, type Pack22Dictionary } from '@/locales/pack22';
import { pack23Es, pack23En, type Pack23Dictionary } from '@/locales/pack23';
import { pack24Es, pack24En, type Pack24Dictionary } from '@/locales/pack24';

export type Dictionary = BaseDictionary & AuthDictionary & AdminDictionary & MediaDictionary & AssistantDictionary & Pack12Dictionary & Pack13Dictionary & StudioDictionary & Pack16Dictionary & Pack17Dictionary & Pack18Dictionary & Pack19Dictionary & Pack20Dictionary & Pack21Dictionary & Pack22Dictionary & Pack23Dictionary & Pack24Dictionary;
export type Locale = 'es' | 'en';

/** Registrar un idioma nuevo = añadir su archivo base + auth */
const REGISTRIES: Record<Locale, Dictionary> = {
  es: { ...baseEs, ...authEs, ...adminEs, ...mediaEs, ...assistantEs, ...pack12Es, ...pack13Es, ...studioEs, ...pack16Es, ...pack17Es, ...pack18Es, ...pack19Es, ...pack20Es, ...pack21Es, ...pack22Es, ...pack23Es, ...pack24Es },
  en: { ...baseEn, ...authEn, ...adminEn, ...mediaEn, ...assistantEn, ...pack12En, ...pack13En, ...studioEn, ...pack16En, ...pack17En, ...pack18En, ...pack19En, ...pack20En, ...pack21En, ...pack22En, ...pack23En, ...pack24En },
};

const STORAGE_KEY = 'north-locale';

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: keyof Dictionary, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

function readLocale(): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'es' || stored === 'en') return stored;
  } catch {
    /* storage no disponible */
  }
  return 'es';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage no disponible */
    }
  }, []);

  const t = useCallback(
    (key: keyof Dictionary, vars?: Record<string, string | number>) => {
      let value: string = REGISTRIES[locale][key] ?? REGISTRIES.es[key] ?? String(key);
      if (vars) {
        for (const [name, replacement] of Object.entries(vars)) {
          value = value.replaceAll(`{${name}}`, String(replacement));
        }
      }
      return value;
    },
    [locale]
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used within I18nProvider');
  return context;
}