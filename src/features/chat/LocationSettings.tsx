import { useEffect, useRef, useState } from 'react';
import { townLabel, type Town, type WeatherService } from '../../weather/weather.js';
import { Icon } from './icons.js';

export function LocationSettings({ town, weather, disabled, saveTown, startEditing = false }: {
  town: Town | null; weather: WeatherService; disabled: boolean; saveTown: (town: Town | null) => void; startEditing?: boolean;
}) {
  const [editing, setEditing] = useState(startEditing);
  const [query, setQuery] = useState(startEditing ? town?.name ?? '' : '');
  const [choices, setChoices] = useState<readonly Town[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  function cancel() { active.current?.abort(); active.current = null; setEditing(false); setBusy(false); setChoices([]); setError(''); }
  async function search() {
    if (disabled || query.trim().length < 2) return;
    active.current?.abort(); const controller = new AbortController(); active.current = controller;
    setBusy(true); setChoices([]); setError('');
    try {
      const result = await weather.search(query, controller.signal);
      if (controller.signal.aborted) return;
      if (result.ok) { setChoices(result.value); if (!result.value.length) setError('No towns found. Try adding the country.'); }
      else setError('I couldn’t find that town. Try the town and country again.');
    } catch { if (!controller.signal.aborted) setError('The town search couldn’t finish. Please try again.'); }
    finally { if (!controller.signal.aborted) setBusy(false); }
  }
  return <section className="settings-section location-settings" aria-label="Weather location">
    <h3>Weather location</h3><p className="saved-town">{town ? townLabel(town) : 'No town saved yet'}</p>
    <p className="settings-hint">{town ? 'Used for your forecasts and outfits, even in a new chat.' : 'Choose a town here or tell your stylist once.'}</p>
    {!editing ? <div className="location-actions"><button className="text-button" disabled={disabled} onClick={() => { setEditing(true); setQuery(town?.name ?? ''); }}>{town ? 'Change town' : 'Choose a town'}<Icon name="arrow" size={14} /></button>{town && <button className="text-button" disabled={disabled} onClick={() => saveTown(null)}>Forget town</button>}</div>
      : <form className="location-search" onSubmit={e => { e.preventDefault(); void search(); }}>
        <label htmlFor="weather-town">Town or city</label><div className="location-search-row"><input id="weather-town" value={query} maxLength={100} placeholder="Town, country" autoFocus disabled={disabled} onChange={e => { active.current?.abort(); setBusy(false); setChoices([]); setError(''); setQuery(e.target.value); }} /><button className="soft-button primary" disabled={disabled || busy || query.trim().length < 2}>Search</button></div>
        {busy && <p role="status">Finding towns…</p>}{error && <p role="alert">{error}</p>}
        <div className="location-results">{choices.map(choice => <button className="soft-button" type="button" disabled={disabled} key={choice.id} onClick={() => { saveTown(choice); cancel(); }}><span>{townLabel(choice)}</span><Icon name="check" size={16} /></button>)}</div>
        <button className="text-button" type="button" onClick={cancel}>Cancel</button>
      </form>}
  </section>;
}
