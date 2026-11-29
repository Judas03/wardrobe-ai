import { z } from 'zod';
import { townSchema } from '../../weather/weather.js';

export const UI_SETTINGS_KEY = 'wardrobe-ui-settings-v1';
const schema = z.object({ schemaVersion: z.literal(1), town: townSchema.nullable(),
  theme: z.enum(['system', 'light', 'dark']) });
export type UiSettings = z.infer<typeof schema>;
export type Theme = UiSettings['theme'];
export const defaultUiSettings: UiSettings = { schemaVersion: 1, town: null, theme: 'system' };
type SettingsStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function readUiSettings(storage: SettingsStorage): UiSettings {
  try {
    const raw = storage.getItem(UI_SETTINGS_KEY);
    if (!raw || raw.length > 4_096) return { ...defaultUiSettings };
    const result = schema.safeParse(JSON.parse(raw));
    return result.success ? result.data : { ...defaultUiSettings };
  } catch { return { ...defaultUiSettings }; }
}

export function writeUiSettings(storage: SettingsStorage, settings: UiSettings): boolean {
  try { storage.setItem(UI_SETTINGS_KEY, JSON.stringify(schema.parse(settings))); return true; }
  catch { return false; }
}

export function clearUiSettings(storage: SettingsStorage): boolean {
  try { storage.removeItem(UI_SETTINGS_KEY); return true; }
  catch { return false; }
}
