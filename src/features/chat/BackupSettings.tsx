import { useEffect, useRef, useState } from 'react';
import type { LocalDataExportV1 } from '../../domain/index.js';
import { MAX_BACKUP_BYTES, parseBackup } from '../../storage/backup.js';
import { Icon } from './icons.js';

export function BackupSettings({ open, disabled, hasWardrobe, restore, notice }: {
  open: boolean; disabled: boolean; hasWardrobe: boolean;
  restore: (backup: LocalDataExportV1) => Promise<string>; notice: (message: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const [reading, setReading] = useState(false);
  const [backup, setBackup] = useState<LocalDataExportV1 | null>(null);
  useEffect(() => { if (!open) { ++sequence.current; setBackup(null); setReading(false); } }, [open]);
  useEffect(() => () => { ++sequence.current; }, []);
  async function select(file: File) {
    const epoch = ++sequence.current; setBackup(null); setReading(true); notice('');
    try {
      if (!file.size || file.size > MAX_BACKUP_BYTES) throw new Error();
      const parsed = parseBackup(JSON.parse(await file.text()));
      for (const photo of parsed.photos) {
        if (epoch !== sequence.current) return;
        const bitmap = await createImageBitmap(photo.blob);
        const valid = bitmap.width === photo.width && bitmap.height === photo.height;
        bitmap.close();
        if (!valid) throw new Error();
      }
      if (epoch === sequence.current) setBackup(parsed.data);
    } catch { if (epoch === sequence.current) notice('This file couldn’t be restored. Choose an original Wardrobe JSON backup (up to 256 MiB) with valid photos. Nothing was changed.'); }
    finally { if (epoch === sequence.current) setReading(false); }
  }
  return <div className="backup-settings">
    <input ref={file} type="file" accept=".json,application/json" hidden aria-label="Choose wardrobe backup" onChange={event => {
      const selected = event.target.files?.[0]; event.target.value = ''; if (selected) void select(selected);
    }} />
    <div className="settings-actions"><button disabled={disabled || reading} onClick={() => { notice(''); file.current?.click(); }}>
      {reading ? 'Checking backup…' : 'Restore wardrobe backup'}<Icon name="arrow" size={16} />
    </button></div>
    {backup && <div className="delete-data-prompt" aria-label="Backup review">
      <p>Backup from {new Date(backup.exportedAt).toLocaleString()}: {backup.garments.length} pieces, {backup.photos.length} photos, {backup.wearHistory.length} wear records and {backup.wearHistory.filter(entry => entry.rating).length} ratings.</p>
      <p>{backup.preferences?.personalProfile ? 'Includes your saved personalization profile and all influence settings.' : 'No personalization profile in this backup.'} {backup.uiSettings ? 'Includes saved town and appearance.' : 'This older backup has no town or appearance; your current settings will stay.'}</p>
      <p>Restore replaces your saved profile and starts a new chat. Chat messages, personal try-on photos, generated previews and pending approvals are excluded. The file stays on this device.</p>
      {hasWardrobe ? <p role="alert">Your wardrobe already has clothes or history. They will be kept. Restore this backup in a fresh browser profile to recover it separately.</p>
        : <button className="soft-button" disabled={disabled || reading} onClick={async () => { const selected = backup; setBackup(null); notice(await restore(selected)); }}>Restore this backup</button>}
      <button className="text-button" disabled={disabled} onClick={() => { ++sequence.current; setBackup(null); }}>Cancel restore</button>
    </div>}
  </div>;
}
