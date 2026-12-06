import { useI18n, locales } from "../i18n";
import { updateSettings, useSettings, type Theme } from "../storage/settings";
import { Dialog } from "./Dialog";
import { Segmented } from "./ui";
import { StorageStatus } from "./StorageStatus";

export const APP_VERSION = "0.1.0";

export function ThemeLanguage() {
  const { t, locale, setLocale } = useI18n();
  const { theme } = useSettings();
  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2 text-sm font-medium">{t("settings.theme")}</div>
        <Segmented<Theme>
          label={t("settings.theme")}
          value={theme}
          onChange={(v) => updateSettings({ theme: v })}
          options={(["light", "dark", "system"] as const).map((v) => ({ value: v, label: t(`settings.themes.${v}`) }))}
        />
      </div>
      <div>
        <label htmlFor="lang" className="mb-2 block text-sm font-medium">{t("settings.language")}</label>
        <select
          id="lang"
          value={locale}
          onChange={(e) => setLocale(e.target.value)}
          className="rounded-md border border-line bg-surface px-3 py-2 text-sm"
        >
          {Object.entries(locales).map(([code, l]) => (
            <option key={code} value={code}>{l.label}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog title={t("settings.title")} onClose={onClose} wide>
      <div className="space-y-7">
        <section>
          <h3 className="mb-3 text-sm font-semibold">{t("settings.appearance")}</h3>
          <ThemeLanguage />
        </section>
        <section>
          <h3 className="mb-3 text-sm font-semibold">{t("settings.storage")}</h3>
          <StorageStatus />
        </section>
        <section>
          <h3 className="mb-2 text-sm font-semibold">{t("settings.about")}</h3>
          <p className="text-sm text-muted">{t("settings.aboutBody")}</p>
          <p className="mt-1 text-xs text-muted">{t("settings.version", { version: APP_VERSION })}</p>
        </section>
      </div>
    </Dialog>
  );
}
