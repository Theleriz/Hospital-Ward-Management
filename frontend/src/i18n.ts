// Interface language: Russian (the source language) and English.
//
// The Russian text itself is the message key: t("Выйти") shows "Выйти" in Russian
// and EN["Выйти"] in English. Every key passed to t() must exist in locales/en.ts,
// otherwise TypeScript stops the build, so no screen can stay half-translated.
// The choice is remembered in this browser and sent to the backend in the
// X-MedBase-Lang header, so error messages from the API come in the same language.

import { useSyncExternalStore } from "react";

import { EN } from "./locales/en";

export type Lang = "ru" | "en";
export type MsgKey = keyof typeof EN;
type Vars = Record<string, string | number>;

export const LANGUAGES: { code: Lang; short: string; name: string }[] = [
  { code: "ru", short: "RU", name: "Русский" },
  { code: "en", short: "EN", name: "English" },
];

const LANG_KEY = "medbase:lang";
const listeners = new Set<() => void>();

function storedLang(): Lang | null {
  try {
    const value = localStorage.getItem(LANG_KEY);
    return value === "ru" || value === "en" ? value : null;
  } catch {
    return null;
  }
}

let current: Lang = storedLang() ?? "ru";

export function getLang(): Lang {
  return current;
}

/** Called once before the first render: <html lang> matches the stored choice. */
export function applyStoredLang(): void {
  document.documentElement.lang = current;
}

export function setLang(next: Lang): void {
  if (next === current) return;
  current = next;
  document.documentElement.lang = next;
  try {
    localStorage.setItem(LANG_KEY, next);
  } catch {
    // Private mode: the choice lasts until reload
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Current language; the component re-renders when it changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}

function fill(text: string, vars?: Vars): string {
  return vars ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match)) : text;
}

/** Translated text; {name} placeholders are filled from vars. */
export function t(key: MsgKey, vars?: Vars): string {
  return fill(current === "en" ? EN[key] : key, vars);
}

/** Russian plural form: 1 пациент, 2 пациента, 5 пациентов. */
function ruPluralIndex(n: number): 0 | 1 | 2 {
  const ones = Math.abs(n) % 10;
  const tens = Math.abs(n) % 100;
  if (ones === 1 && tens !== 11) return 0;
  if (ones >= 2 && ones <= 4 && (tens < 12 || tens > 14)) return 1;
  return 2;
}

/**
 * Count with the right word form. The key holds three Russian forms "один|два|пять",
 * the English text two forms "one|other"; {n} is the number.
 */
export function tn(key: MsgKey, n: number, vars?: Vars): string {
  const forms = (current === "en" ? EN[key] : key).split("|");
  const form = current === "en" ? forms[n === 1 ? 0 : 1] : forms[ruPluralIndex(n)];
  return fill(form ?? forms[0]!, { n, ...vars });
}

/**
 * Text that comes from the server or the database (an alert description, a reason):
 * translated when it is one of the known phrases, otherwise shown as it is.
 */
export function tData(text: string): string;
export function tData(text: string | null): string | null;
export function tData(text: string | null): string | null {
  if (text === null || current === "ru") return text;
  return (EN as Record<string, string>)[text] ?? text;
}

/** Locale for dates and numbers: 24-hour time in both languages. */
export function locale(): string {
  return current === "en" ? "en-GB" : "ru-RU";
}

const formats = new Map<string, Intl.DateTimeFormat>();

/** Date/time format in the current language (cached per language and options). */
export function dateFormat(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${current}|${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(locale(), options);
    formats.set(key, format);
  }
  return format;
}
