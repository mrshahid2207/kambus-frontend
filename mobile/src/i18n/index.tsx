import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { readJson, writeJson } from '../session/storage';
import driver from './driver.json';
import login from './login.json';

/** The words come unchanged from the web apps (index.html and driver.js). */
export type Lang = 'en' | 'hi' | 'te';
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'en', name: 'English' },
  { id: 'hi', name: 'हिन्दी' },
  { id: 'te', name: 'తెలుగు' },
];
export const SPEECH_LANG: Record<Lang, string> = { en: 'en-IN', hi: 'hi-IN', te: 'te-IN' };

const en = { ...driver.en, ...login.en };
export type Key = keyof typeof en;
const words: Record<Lang, Partial<Record<Key, string>>> = {
  en,
  hi: { ...driver.hi, ...login.hi },
  te: { ...driver.te, ...login.te },
};
export type Translate = (key: Key, params?: Record<string, string | number>) => string;
const Context = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: Translate } | null>(null);

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, set] = useState<Lang>('en');
  useEffect(() => {
    void readJson<Lang>('kambus_lang').then((l) => l && l in words && set(l));
  }, []);
  const setLang = useCallback((l: Lang) => {
    set(l);
    void writeJson('kambus_lang', l);
  }, []);
  const value = useMemo(() => {
    const t: Translate = (key, params) =>
      Object.entries(params ?? {}).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), words[lang][key] ?? en[key]);
    return { lang, setLang, t };
  }, [lang, setLang]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useLang() {
  const value = useContext(Context);
  if (!value) throw new Error('useLang needs LanguageProvider');
  return value;
}
