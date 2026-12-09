// Interface language (EN / RU): the dictionary is complete and consistent, and the
// helpers pick the right text, plural form and date format for the chosen language.

import { afterEach, describe, expect, it } from "vitest";

import { dateFormat, getLang, setLang, t, tData, tn, type MsgKey } from "./i18n";
import { EN } from "./locales/en";

const CYRILLIC = /[Ѐ-ӿ]/;
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

afterEach(() => setLang("ru"));

describe("English dictionary", () => {
  const entries = Object.entries(EN) as [MsgKey, string][];

  it.each(entries)("«%s» has an English text without Cyrillic", (_key, text) => {
    expect(text.trim()).not.toBe("");
    expect(text).not.toMatch(CYRILLIC);
  });

  it.each(entries)("«%s» keeps the same placeholders", (key, text) => {
    // Plural keys hold several forms; every form must use the same placeholders
    const ruForms = key.split("|");
    const enForms = text.split("|");
    const expected = placeholders(ruForms[0]!);
    for (const form of [...ruForms, ...enForms]) expect(placeholders(form)).toEqual(expected);
    if (ruForms.length > 1) {
      expect(ruForms).toHaveLength(3);
      expect(enForms).toHaveLength(2);
    } else {
      expect(enForms).toHaveLength(1);
    }
  });
});

describe("helpers", () => {
  it("Russian is the default and the key is the Russian text", () => {
    expect(getLang()).toBe("ru");
    expect(t("Войти")).toBe("Войти");
    expect(t("Журнал {id}", { id: "ALT-1" })).toBe("Журнал ALT-1");
  });

  it("switches to English and remembers the choice", () => {
    setLang("en");

    expect(t("Войти")).toBe("Sign in");
    expect(t("Журнал {id}", { id: "ALT-1" })).toBe("Log of ALT-1");
    expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem("medbase:lang")).toBe("en");
  });

  it.each([
    ["ru", 1, "1 пациент"],
    ["ru", 3, "3 пациента"],
    ["ru", 5, "5 пациентов"],
    ["ru", 11, "11 пациентов"],
    ["ru", 21, "21 пациент"],
    ["en", 1, "1 patient"],
    ["en", 2, "2 patients"],
    ["en", 0, "0 patients"],
  ] as const)("plural in %s for %i: «%s»", (lang, n, text) => {
    setLang(lang);
    expect(tn("{n} пациент|{n} пациента|{n} пациентов", n)).toBe(text);
  });

  it("translates known data texts and leaves the rest as it is", () => {
    setLang("en");
    expect(tData("Детская палата")).toBe("Paediatric Ward");
    expect(tData("ICU Unit A")).toBe("ICU Unit A");
    expect(tData(null)).toBeNull();
  });

  it("formats dates in the chosen language with a 24-hour clock", () => {
    const date = new Date(2026, 11, 20, 14, 5);
    const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" };

    expect(dateFormat(options).format(date)).toMatch(/декабря/);
    setLang("en");
    const english = dateFormat(options).format(date);
    expect(english).toMatch(/December/);
    expect(english).toMatch(/14:05/);
  });
});
