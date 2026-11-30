import { useEffect, useId, useState, type FormEvent } from 'react';
import { emptyPersonalProfile, personalProfileSchema, PROFILE_FACTORS, SKIN_TONES, type PersonalProfile } from '../../domain/index.js';
import './personalization.css';

const COLORS = ['Black', 'White', 'Blue', 'Green', 'Red', 'Pink', 'Purple', 'Beige', 'Brown', 'Gray'];
const STYLES = ['Casual', 'Minimal', 'Streetwear', 'Classic', 'Athletic', 'Formal', 'Bohemian', 'Vintage'];
function list(text: string) { return [...new Set(text.split(',').map(value => value.trim()).filter(Boolean))]; }

export function PersonalizationSettings({ profile, disabled, ready, error, saving, onSave, onReload }: {
  profile: PersonalProfile | null; disabled: boolean; ready: boolean; error: string; saving: boolean;
  onSave(profile: PersonalProfile): Promise<boolean>; onReload(): Promise<void>;
}) {
  const formId = useId();
  const blocked = disabled || saving || !ready;
  const [draft, setDraft] = useState(() => profile ?? emptyPersonalProfile());
  const [colors, setColors] = useState(() => profile?.favoriteColors.join(', ') ?? '');
  const [styles, setStyles] = useState(() => profile?.favoriteStyles.join(', ') ?? '');
  const [notice, setNotice] = useState('');
  const [validation, setValidation] = useState('');
  const profileKey = JSON.stringify(profile);
  useEffect(() => {
    const saved = JSON.parse(profileKey) as PersonalProfile | null;
    setDraft(saved ?? emptyPersonalProfile());
    setColors(saved?.favoriteColors.join(', ') ?? '');
    setStyles(saved?.favoriteStyles.join(', ') ?? '');
  }, [profileKey]);
  function change(patch: Partial<PersonalProfile>) { setDraft(value => ({ ...value, ...patch })); setNotice(''); setValidation(''); }
  async function submit(event: FormEvent) {
    event.preventDefault(); setNotice(''); setValidation('');
    const parsed = personalProfileSchema.safeParse({ ...draft, favoriteColors: list(colors), favoriteStyles: list(styles) });
    if (!parsed.success) { setValidation('Choose up to five colors and five styles, each under 40 characters, and check your measurements.'); return; }
    if (await onSave(parsed.data)) setNotice('Profile saved. Your next outfit request will use these preferences.');
  }
  return <section className="settings-section personalization" aria-label="Personalization">
    <h3>Your personal style</h3>
    <p className="settings-hint">Share as much or as little as you like. Your profile stays on this device and helps your local stylist choose outfits.</p>
    <form id={formId} className="profile-scroll" onSubmit={event => { void submit(event); }}>
      <fieldset disabled={disabled || saving || !ready} className="profile-fields">
        <h4 className="profile-group-title">About you</h4><div className="profile-grid">
          <label>Nickname<input name="nickname" value={draft.nickname} maxLength={40} autoComplete="nickname" placeholder="What should I call you?" onChange={e => change({ nickname: e.target.value })} /></label>
          <label>Gender<input name="gender" list="profile-genders" value={draft.gender} maxLength={40} placeholder="Choose or describe" onChange={e => change({ gender: e.target.value })} /><datalist id="profile-genders"><option value="Woman" /><option value="Man" /><option value="Non-binary" /><option value="Prefer not to say" /></datalist></label>
          <label>Weight (kg)<input name="weightKg" type="number" min={1} max={500} step="0.1" inputMode="decimal" value={draft.weightKg ?? ''} placeholder="Optional" onChange={e => change({ weightKg: e.target.value === '' ? null : Number(e.target.value) })} /></label>
          <label>Height (cm)<input name="heightCm" type="number" min={30} max={300} step="0.1" inputMode="decimal" value={draft.heightCm ?? ''} placeholder="Optional" onChange={e => change({ heightCm: e.target.value === '' ? null : Number(e.target.value) })} /></label>
        </div>
        <fieldset className="skin-tone-picker"><legend>Skin tone <span>{SKIN_TONES.find(tone => tone.id === draft.skinTone)?.label ?? 'Optional'}</span></legend>
          <p id="skin-tone-hint" className="settings-hint">Pick the closest shade. Screen colors are approximate.</p>
          <div className="skin-tone-options" aria-describedby="skin-tone-hint">{SKIN_TONES.map(tone => <label key={tone.id} title={tone.label}>
            <input type="radio" name="skinTone" value={tone.id} checked={draft.skinTone === tone.id} onChange={() => change({ skinTone: tone.id })} />
            <span className="skin-tone-swatch" style={{ backgroundColor: tone.color }} aria-hidden="true">{draft.skinTone === tone.id ? '✓' : ''}</span><span className="visually-hidden">{tone.label}</span>
          </label>)}</div>
          {draft.skinTone && <button type="button" className="text-button" onClick={() => change({ skinTone: null })}>Clear skin tone</button>}
        </fieldset>
        <h4 className="profile-group-title">Your preferences</h4><label className="profile-list-field">Favorite colors<input name="favoriteColors" value={colors} maxLength={210} placeholder="Blue, black, cream…" onChange={e => { setColors(e.target.value); setNotice(''); }} /></label>
        <div className="profile-chips" aria-label="Suggested colors">{COLORS.map(color => <button key={color} type="button" disabled={list(colors).length >= 5 && !list(colors).some(value => value.toLowerCase() === color.toLowerCase())} aria-pressed={list(colors).some(value => value.toLowerCase() === color.toLowerCase())} onClick={() => { const selected = list(colors); setColors((selected.some(value => value.toLowerCase() === color.toLowerCase()) ? selected.filter(value => value.toLowerCase() !== color.toLowerCase()) : [...selected, color]).join(', ')); setNotice(''); }}>{color}</button>)}</div>
        <label className="profile-list-field">Favorite styles<input name="favoriteStyles" value={styles} maxLength={210} placeholder="Casual, minimal, streetwear…" onChange={e => { setStyles(e.target.value); setNotice(''); }} /></label>
        <div className="profile-chips" aria-label="Suggested styles">{STYLES.map(style => <button key={style} type="button" disabled={list(styles).length >= 5 && !list(styles).some(value => value.toLowerCase() === style.toLowerCase())} aria-pressed={list(styles).some(value => value.toLowerCase() === style.toLowerCase())} onClick={() => { const selected = list(styles); setStyles((selected.some(value => value.toLowerCase() === style.toLowerCase()) ? selected.filter(value => value.toLowerCase() !== style.toLowerCase()) : [...selected, style]).join(', ')); setNotice(''); }}>{style}</button>)}</div>
        <p className="settings-hint">Choose chips or type up to five of each, separated by commas.</p>
        <details className="profile-weights"><summary>What matters most?</summary><p className="settings-hint">Adjust each influence from 0 to 100. Higher values matter more; empty fields and 0 are ignored. Your current request, weather and occasion come first.</p>
          {PROFILE_FACTORS.map(factor => <label className="profile-weight" key={factor.key}><span>{factor.label}</span><input type="range" min={0} max={100} step={5} aria-label={`${factor.label} importance`} value={draft.weights[factor.key]} onChange={e => change({ weights: { ...draft.weights, [factor.key]: Number(e.target.value) } })} /><output>{draft.weights[factor.key]}</output></label>)}
          <p className="settings-hint">Nickname personalizes your greeting. Measurements guide styling context, but cannot confirm garment fit. Gender and skin tone never restrict which clothes you can wear.</p>
          <button className="text-button" type="button" onClick={() => change({ weights: emptyPersonalProfile().weights })}>Reset influences</button>
        </details>
      </fieldset>
    </form>
    <div className="profile-footer">
      <div className="profile-actions"><button type="submit" form={formId} disabled={blocked} className="soft-button primary">{saving ? 'Saving…' : 'Save profile'}</button><button type="button" disabled={blocked} className="text-button" onClick={() => { setDraft(emptyPersonalProfile()); setColors(''); setStyles(''); setNotice('Save your profile to clear the saved details.'); }}>Clear profile</button></div>
      {validation && <p className="settings-warning" role="alert">{validation}</p>}
      {error && <p className="settings-warning" role="alert">{error}</p>}
      {!ready && <button type="button" className="text-button" onClick={() => { void onReload(); }}>Reload profile</button>}
      {notice && <p className="profile-notice" role="status">{notice}</p>}
    </div>
  </section>;
}
