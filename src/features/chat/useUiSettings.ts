import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Town } from '../../weather/weather.js';
import { clearUiSettings, defaultUiSettings, readUiSettings, UI_SETTINGS_KEY, writeUiSettings, type Theme, type UiSettings } from './uiSettings.js';

function read(): UiSettings {
  try { return readUiSettings(window.localStorage); } catch { return { ...defaultUiSettings }; }
}

export function useUiSettings() {
  const [settings, setSettings] = useState(read);
  const current = useRef(settings);
  const [settingsError, setSettingsError] = useState('');
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  const resolvedTheme = settings.theme === 'system' ? (systemDark ? 'dark' : 'light') : settings.theme;

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => setSystemDark(media.matches);
    media.addEventListener('change', update); update();
    const sync = (event: StorageEvent) => {
      if (event.key !== UI_SETTINGS_KEY && event.key !== null) return;
      const value = read(); current.current = value; setSettings(value); setSettingsError('');
    };
    window.addEventListener('storage', sync);
    return () => { media.removeEventListener('change', update); window.removeEventListener('storage', sync); };
  }, []);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.colorScheme = resolvedTheme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolvedTheme === 'dark' ? '#171c19' : '#fcfbf6');
  }, [resolvedTheme]);

  function update(patch: Partial<Pick<UiSettings, 'town' | 'theme'>>) {
    const next = { ...current.current, ...patch };
    let saved = false;
    try { saved = writeUiSettings(window.localStorage, next); } catch { /* Storage may be blocked. */ }
    current.current = next; setSettings(next);
    setSettingsError(saved ? '' : 'These settings apply to this visit, but this browser couldn’t save them for next time.');
    return saved;
  }
  function resetSettings() {
    let cleared = false;
    try { cleared = clearUiSettings(window.localStorage); } catch { /* Report the incomplete deletion below. */ }
    current.current = { ...defaultUiSettings }; setSettings(current.current);
    setSettingsError(cleared ? '' : 'Saved settings couldn’t be removed. Please allow browser storage and try again.');
    return cleared;
  }
  return { town: settings.town, theme: settings.theme, resolvedTheme, settingsError, resetSettings,
    restoreSettings: (value: UiSettings) => update({ town: value.town, theme: value.theme }),
    saveTown: (town: Town | null) => update({ town }),
    rememberFirstTown: (town: Town) => { if (!current.current.town) update({ town }); },
    setTheme: (theme: Theme) => update({ theme }) };
}
