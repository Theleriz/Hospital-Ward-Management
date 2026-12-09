import { LANGUAGES, setLang, t, useLang } from "./i18n";

/** RU | EN toggle. "sidebar": light text on the dark sidebar; "surface": on a normal card. */
export default function LanguageSwitch({ tone = "surface" }: { tone?: "sidebar" | "surface" }) {
  const lang = useLang();
  const frame =
    tone === "sidebar"
      ? "bg-white/5 ring-1 ring-white/10"
      : "bg-[var(--surface-2)] ring-1 ring-[var(--border)]";
  return (
    <div role="group" aria-label={t("Язык интерфейса")} className={`inline-flex rounded-lg p-0.5 ${frame}`}>
      {LANGUAGES.map(({ code, short, name }) => {
        const active = code === lang;
        const look = active
          ? "bg-[var(--brand)] text-white shadow-sm"
          : tone === "sidebar"
            ? "bg-transparent text-[var(--sidebar-muted)] hover:text-white"
            : "bg-transparent text-[var(--muted)] hover:text-[var(--text)]";
        return (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={active}
            title={name}
            onClick={() => setLang(code)}
            className={`min-h-0 rounded-md border-0 px-2.5 py-1 text-xs font-semibold transition-colors ${look}`}
          >
            {short}
          </button>
        );
      })}
    </div>
  );
}
