import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Resolves the desktop Chrome executable across macOS, Windows, and Linux.
 */
export function resolveChromeExecutable() {
  if (process.env.WARDROBE_CHROME) {
    return process.env.WARDROBE_CHROME;
  }
  if (process.platform === 'darwin') {
    return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  }
  if (process.platform === 'win32') {
    const candidates = [
      process.env.ProgramFiles && join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      process.env['ProgramFiles(x86)'] && join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
      process.env.LocalAppData && join(process.env.LocalAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ].filter(Boolean);
    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return 'google-chrome';
}
