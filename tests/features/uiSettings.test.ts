import { describe, expect, it } from 'vitest';
import { clearUiSettings, defaultUiSettings, readUiSettings, UI_SETTINGS_KEY, writeUiSettings } from '../../src/features/chat/uiSettings.js';

const town = { id: 1, name: 'Bangkok', country: 'Thailand', admin1: 'Bangkok', latitude: 13.75, longitude: 100.5, timezone: 'Asia/Bangkok' };
function storage(initial?: string) {
  const data = new Map(initial ? [[UI_SETTINGS_KEY, initial]] : []);
  return { getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); }, removeItem: (key: string) => { data.delete(key); } };
}
describe('saved appearance and weather location', () => {
  it('restores the complete town without needing geocoding and keeps the theme', () => {
    const local = storage(); const settings = { ...defaultUiSettings, town, theme: 'dark' as const };
    expect(writeUiSettings(local, settings)).toBe(true);
    expect(readUiSettings(local)).toEqual(settings);
  });
  it.each(['{', '{}', 'x'.repeat(4097), JSON.stringify({ ...defaultUiSettings, schemaVersion: 2 }),
    JSON.stringify({ ...defaultUiSettings, theme: 'unexpected' }),
    JSON.stringify({ ...defaultUiSettings, town: { ...town, latitude: 91 } }),
    JSON.stringify({ ...defaultUiSettings, town: { name: 'Bangkok' } })])('ignores corrupt, unsupported or incomplete saved settings', raw => {
    expect(readUiSettings(storage(raw))).toEqual(defaultUiSettings);
  });
  it('reports blocked writes and deletion instead of claiming they persisted', () => {
    const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('quota'); }, removeItem: () => { throw new Error('blocked'); } };
    expect(readUiSettings(blocked)).toEqual(defaultUiSettings);
    expect(writeUiSettings(blocked, { ...defaultUiSettings, town })).toBe(false);
    expect(clearUiSettings(blocked)).toBe(false);
  });
  it('forgets only the saved town while preserving appearance, and clears both on deletion', () => {
    const local = storage(); writeUiSettings(local, { ...defaultUiSettings, town, theme: 'dark' });
    writeUiSettings(local, { ...readUiSettings(local), town: null });
    expect(readUiSettings(local)).toEqual({ ...defaultUiSettings, theme: 'dark' });
    expect(clearUiSettings(local)).toBe(true);
    expect(local.getItem(UI_SETTINGS_KEY)).toBe(null);
    expect(readUiSettings(local)).toEqual(defaultUiSettings);
  });
});
