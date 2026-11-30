import { useCallback, useEffect, useRef, useState } from 'react';
import { personalProfileSchema, type PersonalProfile, type UserPreferences, type WardrobeRepositoryV1 } from '../../domain/index.js';

export function usePersonalProfile(repository: WardrobeRepositoryV1) {
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [profileReady, setReady] = useState(false);
  const [profileError, setError] = useState('');
  const [profileSaving, setSaving] = useState(false);
  const current = useRef<UserPreferences | null>(null);
  const mounted = useRef(false);
  const sequence = useRef(0);
  const saving = useRef(false);
  const reloadProfile = useCallback(async () => {
    if (saving.current) return;
    const epoch = ++sequence.current;
    try {
      const result = await repository.getPreferences();
      if (!mounted.current || epoch !== sequence.current) return;
      if (!result.ok || (result.value?.personalProfile && !personalProfileSchema.safeParse(result.value.personalProfile).success)) {
        setReady(false); setError('Your profile couldn’t be loaded. Reload your profile to try again.'); return;
      }
      current.current = result.value; setPreferences(result.value); setReady(true); setError('');
    } catch { if (mounted.current && epoch === sequence.current) { setReady(false); setError('Your profile couldn’t be loaded. Reload your profile to try again.'); } }
  }, [repository]);
  useEffect(() => {
    mounted.current = true;
    void reloadProfile();
    const focus = () => { void reloadProfile(); };
    window.addEventListener('focus', focus);
    return () => { mounted.current = false; ++sequence.current; window.removeEventListener('focus', focus); };
  }, [reloadProfile]);

  async function saveProfile(input: PersonalProfile): Promise<boolean> {
    if (!profileReady || saving.current) return false;
    const parsed = personalProfileSchema.safeParse(input);
    if (!parsed.success) { setError('Check your profile values and try again.'); return false; }
    ++sequence.current; saving.current = true; setSaving(true); setError('');
    try {
      const previous = current.current;
      const result = await repository.savePreferences({ expectedRevision: previous?.revision ?? null,
        aiMode: previous?.aiMode ?? 'LOCAL_ONLY', stylePreferences: previous?.stylePreferences ?? '', personalProfile: parsed.data });
      if (!mounted.current) return false;
      if (!result.ok) {
        if (result.error.code === 'STALE_REVISION') setReady(false);
        setError(result.error.code === 'STALE_REVISION' ? 'Your profile changed in another tab. Reload your profile before saving again.' : 'Your profile couldn’t be saved. Your previous profile is still saved. Please try again.');
        return false;
      }
      current.current = result.value; setPreferences(result.value); return true;
    } catch { if (mounted.current) setError('Your profile couldn’t be saved. Please try again.'); return false; }
    finally { saving.current = false; if (mounted.current) setSaving(false); }
  }
  return { personalProfile: preferences?.personalProfile ?? null, profileReady, profileError, profileSaving, saveProfile, reloadProfile };
}
