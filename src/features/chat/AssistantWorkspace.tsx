import { useEffect, useRef, useState } from 'react';
import { PHOTO_GENERATION_CONFIG, PHOTO_INSTRUCTION } from '../../ai/photoProtocol.js';
import { browserPhotoAIConfig } from '../../ai/browserConfig.js';
import { OfflineStatus } from '../../pwa/OfflineStatus.js';
import { requestPersistentStorage } from '../../pwa/storagePersistence.js';
import { CATEGORY_LABELS, parseTagList } from '../wardrobe/tagUtils.js';
import { forecastTemperature, townLabel } from '../../weather/weather.js';
import { validateOutfitProposal, type Category, type Garment, type OutfitProposal, type OutfitWeatherContext } from '../../domain/index.js';
import { personalTryOn, stylingGuide } from '../../ai/index.js';
import { OutfitBoard } from '../outfits/OutfitBoard.js';
import { OutfitVisualization } from '../outfits/OutfitVisualization.js';
import { autoLabel } from './autoLabel.js';
import { Icon } from './icons.js';
import { statusLabels, type StylistProps } from './stylistTypes.js';
import { useStylist } from './useStylist.js';
import { useThumbnails } from './useThumbnails.js';
import { LocationSettings } from './LocationSettings.js';
import { ActiveWear, WearConfirmation, WearFeedback, WearHistory } from './WearCards.js';
import './stylist.css';

export function AssistantWorkspace(props: StylistProps) {
  const s = useStylist(props);
  const thumbnails = useThumbnails(props.repository, s.garments);
  const [input, setInput] = useState('');
  const [settings, setSettings] = useState(false);
  const [boardProposal, setBoardProposal] = useState<OutfitProposal | null>(null);
  const [visualization, setVisualization] = useState<{ proposal: OutfitProposal; mode: 'guide' | 'personal' } | null>(null);
  const [deletePrompt, setDeletePrompt] = useState(false);
  const [newChatPrompt, setNewChatPrompt] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [rename, setRename] = useState('');
  const [online, setOnline] = useState(navigator.onLine);
  const file = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const tail = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const newChatDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { tail.current?.scrollIntoView({ behavior: 'instant', block: 'end' }); }, [s.messages.length, s.draft?.stage, s.busy, s.confirmation, s.townChoices.length, s.wearConfirmation?.id, s.finishReview?.id, s.activeWears.length, s.feedbackWearId]);
  useEffect(() => { if (settings && !dialog.current?.open) dialog.current?.showModal(); if (!settings && dialog.current?.open) dialog.current.close(); }, [settings]);
  useEffect(() => { if (newChatPrompt && !newChatDialog.current?.open) newChatDialog.current?.showModal(); if (!newChatPrompt && newChatDialog.current?.open) newChatDialog.current.close(); }, [newChatPrompt]);
  useEffect(() => { const update = () => setOnline(navigator.onLine); window.addEventListener('online', update); window.addEventListener('offline', update); return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); }; }, []);
  function attach() { file.current?.click(); }
  function startChat() {
    if (!s.canCancel) return;
    s.clearChat(); s.setWardrobeOpen(false); setInput(''); setDetailId(null); setSettings(false); setNewChatPrompt(false); setBoardProposal(null); setVisualization(null);
    requestAnimationFrame(() => composer.current?.focus());
  }
  function submit(text = input) { if (!text.trim() || s.busy) return; setInput(''); s.setWardrobeOpen(false); void s.send(text); composer.current?.focus(); }
  async function exportData() {
    const result = await props.repository.exportLocalData();
    if (!result.ok) { setSettingsNotice('The backup couldn’t be created. Please try again.'); return; }
    const url = URL.createObjectURL(result.value); const a = document.createElement('a'); a.href = url; a.download = 'my-wardrobe.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); setSettingsNotice('Your backup was downloaded to this device.');
  }
  const selected = s.garments.find(item => item.id === detailId);
  function photo(garment: Garment) {
    return thumbnails[garment.id] ? <img src={thumbnails[garment.id]} alt={garment.label} /> : <span className="piece-placeholder"><Icon name="hanger" size={34} /></span>;
  }
  const activeWearCards = s.activeWears.map(({ wear }) => <ActiveWear key={wear.id} wear={wear} garments={s.garments} photo={photo} busy={!!s.busy} reviewing={s.finishReview?.id === wear.id} onBeginFinish={() => s.beginFinish(wear)} onFinish={items => { void s.finishWear(items); }} onCancel={() => s.setFinishReview(null)} />);
  const feedbackEntry = s.wearHistory.find(entry => entry.wear.id === s.feedbackWearId);
  return <div className="stylist-app">
    <aside className="stylist-sidebar">
      <a className="stylist-brand" href="#" onClick={e => { e.preventDefault(); s.setWardrobeOpen(false); }} aria-label="Wardrobe home"><span className="brand-mark"><Icon name="hanger" size={23} /></span><span>wardrobe<span className="brand-period">.</span></span></a>
      <p className="sidebar-note">A little help getting dressed.</p>
      <nav className="stylist-navigation" aria-label="Main navigation">
        <button className={!s.wardrobeOpen ? 'selected' : ''} onClick={() => s.setWardrobeOpen(false)}><Icon name="chat" /><span>Your stylist</span></button>
        <button aria-label="Wardrobe" className={s.wardrobeOpen ? 'selected' : ''} onClick={() => s.setWardrobeOpen(true)}><Icon name="hanger" /><span>Wardrobe</span><span className="nav-count">{s.garments.length}</span></button>
      </nav>
      <div className="sidebar-bottom"><div className="sidebar-swatch"><span className="swatch-rose" /><span className="swatch-sage" /><span className="swatch-lilac" /></div><p>Your clothes. More possibilities.</p><button className="settings-nav" onClick={() => setSettings(true)}><Icon name="settings" />Settings</button></div>
    </aside>
    <main className="stylist-main">
      <header className="stylist-topbar"><div className="mobile-brand"><Icon name="hanger" /><span>wardrobe.</span></div><span className="desktop-page-title">{s.wardrobeOpen ? 'Your wardrobe' : 'Your personal stylist'}</span>
        <div className="topbar-actions"><button className="town-button" onClick={() => s.town ? setSettings(true) : s.askTown()} disabled={!!s.busy} title={s.town ? `Saved town: ${townLabel(s.town)}` : 'Choose your weather location'}><Icon name="sun" size={18} /><span>{s.town ? s.town.name : 'Add a town'}</span></button><button className="new-chat-button" aria-label="New chat" title="New chat" disabled={!s.canCancel} onClick={() => s.draft ? setNewChatPrompt(true) : startChat()}><Icon name="new-chat" size={18} /><span>New chat</span></button><button className="icon-button theme-toggle" aria-label={s.resolvedTheme === 'dark' ? 'Use light mode' : 'Use dark mode'} title={s.resolvedTheme === 'dark' ? 'Use light mode' : 'Use dark mode'} onClick={() => s.setTheme(s.resolvedTheme === 'dark' ? 'light' : 'dark')}><Icon name={s.resolvedTheme === 'dark' ? 'sun' : 'moon'} /></button><button className="icon-button mobile-settings" aria-label="Settings" onClick={() => setSettings(true)}><Icon name="settings" /></button></div>
      </header>
      {s.wardrobeOpen ? <section className="closet-view">
        <div className="closet-heading"><div><p className="closet-count">{s.garments.length} pieces · {s.garments.filter(g => g.availability === 'AVAILABLE').length} ready to wear</p><h1>A wardrobe that’s yours.</h1></div><button className="soft-button primary" onClick={attach} disabled={!!s.busy}><Icon name="plus" size={17} />Add a piece</button></div>
        {activeWearCards}
        {s.error && <div className="chat-error" role="alert"><p>{s.error}</p></div>}
        <div className="closet-filters" aria-label="Filter clothes">{[['ALL', 'All pieces'], ['AVAILABLE', 'Ready to wear'], ['LAUNDRY', 'Laundry'], ['WEARING', 'Wearing']].map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
        {!s.garments.length ? <div className="closet-empty"><Icon name="hanger" size={58} /><h2>Start with one favourite.</h2><p>Add a photo. I’ll take care of the name and details.</p><button className="soft-button" onClick={attach}>Add your first piece</button></div>
          : <div className="closet-grid">{s.garments.filter(g => filter === 'ALL' || g.availability === filter).map(g => <button className="closet-tile" key={g.id} onClick={() => { setDetailId(g.id); setRename(g.label); s.setSelectedGarmentId(g.id); }}><div className="closet-image">{photo(g)}<span className={`clothing-dot ${g.availability.toLowerCase()}`} aria-label={statusLabels[g.availability]} /></div><span className="closet-name">{g.label}</span><span className="closet-status">{statusLabels[g.availability]}</span></button>)}</div>}
        <WearHistory entries={s.wearHistory} garments={s.garments} photo={photo} busy={!!s.busy} onSave={s.saveFeedback} />
        {selected && <div className="piece-details" role="region" aria-label="Piece details"><button className="icon-button piece-close" aria-label="Close piece details" onClick={() => setDetailId(null)}><Icon name="close" /></button><div className="piece-detail-photo">{photo(selected)}</div><div className="piece-detail-copy"><h2>{selected.label}</h2><p>{[CATEGORY_LABELS[selected.tags.category], ...selected.tags.colors, selected.tags.pattern].filter(Boolean).join(' · ')}</p>
          <div className="status-options" aria-label="Availability">{(['AVAILABLE', 'LAUNDRY', 'UNAVAILABLE'] as const).map(status => <button key={status} disabled={!!s.busy || selected.availability === 'WEARING'} aria-pressed={selected.availability === status} onClick={() => { s.propose({ kind: 'AVAILABILITY', garment: selected, status }); setDetailId(null); }}>{statusLabels[status]}</button>)}</div>
          <button className="text-button" onClick={() => { s.setSelectedGarmentId(selected.id); s.setWardrobeOpen(false); setDetailId(null); setInput(`About my ${selected.label.toLowerCase()}: `); }}>Ask about this piece</button>
          <details><summary>Edit name</summary><form className="rename-form" onSubmit={e => { e.preventDefault(); s.propose({ kind: 'RENAME', garment: selected, label: rename }); setDetailId(null); }}><input aria-label="New name" value={rename} onChange={e => setRename(e.target.value)} maxLength={80} required /><button className="soft-button" disabled={!!s.busy || selected.availability === 'WEARING'}>Review change</button></form></details>
          <button className="text-button danger-text" disabled={!!s.busy || selected.availability === 'WEARING'} onClick={() => { s.propose({ kind: 'DELETE', garment: selected }); setDetailId(null); }}><Icon name="trash" size={15} />Remove piece</button>
        </div></div>}
      </section> : <>
        <div className="chat-scroll" aria-label="Conversation"><div className="chat-content">
          {!s.messages.length && !s.draft && !s.activeWears.length && <section className="stylist-welcome"><div className="welcome-art" aria-hidden="true"><span className="art-rose" /><span className="art-sage" /><span className="art-hanger"><Icon name="hanger" size={64} /></span><span className="art-spark">✳</span></div><h1>What’s the plan today?</h1><p>Tell me where you’re going.<br />We’ll find something that feels like you.</p><div className="starter-prompts"><button onClick={() => submit('Help me choose an outfit for today.')} disabled={!!s.busy}>Dress me for today<Icon name="arrow" size={15} /></button><button onClick={attach} disabled={!!s.busy}>Add a new piece<Icon name="plus" size={16} /></button></div></section>}
          <div className="chat-messages" role="log" aria-label="Chat messages" aria-live="polite" aria-relevant="additions">{s.messages.map(m => <article className={`chat-message ${m.role}`} key={m.id}>{m.role === 'assistant' && <span className="assistant-avatar"><Icon name="hanger" size={17} /></span>}<div className="message-content"><p className="message-text">{m.text}</p>
            {m.weather && <ForecastCard forecast={m.weather} />}
            {m.garmentId && s.garments.find(g => g.id === m.garmentId) && <div className="saved-piece-preview">{photo(s.garments.find(g => g.id === m.garmentId)!)}<span>{s.garments.find(g => g.id === m.garmentId)!.label}</span><Icon name="check" size={17} /></div>}
            {m.outfits?.output.kind === 'OUTFITS' && <div className="chat-outfits">{m.outfits.output.proposals.map((p, index) => { const stale = !validateOutfitProposal(p, s.garments).ok; return <section className="chat-outfit-card" key={p.id} data-stale={stale} aria-label={`Outfit ${index + 1}`}><div className="outfit-photo-strip">{p.items.map(ref => { const g = s.garments.find(item => item.id === ref.garmentId); return g ? <div key={ref.garmentId}>{photo(g)}<span>{g.label}</span></div> : null; })}</div><p>{p.reason}</p><button className="soft-button wear-outfit-button" disabled={!!s.busy || stale} onClick={() => s.proposeWear(p)}>Wear this<Icon name="check" size={15} /></button><div className="outfit-visual-actions"><button className="text-button" disabled={!!s.busy || stale} onClick={() => setBoardProposal(p)}>View outfit board</button><button className="text-button" disabled={!!s.busy || stale} onClick={() => setVisualization({ proposal: p, mode: 'guide' })}>Show styling guide</button><button className="text-button" disabled={!!s.busy || stale} onClick={() => setVisualization({ proposal: p, mode: 'personal' })}>Preview on me</button></div>{stale && <small className="outfit-stale-note">Saved suggestion. These pieces have changed; ask for a fresh outfit to use them.</small>}</section>; })}{m.outfits.considered < m.outfits.totalAvailable && <small>Considering {m.outfits.considered} of {m.outfits.totalAvailable} ready-to-wear pieces.</small>}</div>}
          </div></article>)}</div>
          {activeWearCards}
          {s.wearConfirmation && <WearConfirmation proposal={s.wearConfirmation} garments={s.garments} photo={photo} busy={!!s.busy} onConfirm={() => { void s.confirmWear(); }} onCancel={() => s.setWearConfirmation(null)} />}
          {feedbackEntry && <div className="wear-card feedback-prompt"><WearFeedback key={feedbackEntry.wear.id} entry={feedbackEntry} busy={!!s.busy} onSave={s.saveFeedback} onDismiss={() => s.setFeedbackWearId(null)} /></div>}
          {!!s.townChoices.length && <div className="town-choices">{s.townChoices.map(t => <button className="soft-button" key={t.id} disabled={!!s.busy} onClick={() => s.chooseTown(t)}><Icon name="sun" size={16} /><span>{townLabel(t)}</span><Icon name="arrow" size={15} /></button>)}</div>}
          {s.pendingLocation?.kind === 'OUTFIT' && s.canSkipWeather && !s.busy && <button className="text-button skip-weather" onClick={s.skipWeather}>Choose an outfit without weather</button>}
          {s.draft && <section className="chat-photo-card" aria-label="Add a piece"><button className="icon-button photo-close" aria-label="Discard photo" onClick={s.clearPhoto} disabled={!!s.busy}><Icon name="close" /></button><img className="chat-photo-preview" src={s.draft.url} alt="Photo to add" /><div className="chat-photo-copy">
            {s.draft.stage === 'consent' ? <><h2>Let’s get to know this piece.</h2><p>I’ll suggest a name and details.</p><p className="photo-disclosure">{online ? 'Only this photo is sent to Google for analysis.' : 'You’re offline. Add this piece without AI, or reconnect to analyze it.'}</p><div className="photo-card-actions"><button className="soft-button primary" disabled={!!s.busy || !online} onClick={s.analyzePhoto}>Analyze photo</button><button className="text-button" disabled={!!s.busy} onClick={s.manualPhoto}>Add without AI</button></div></>
              : <><h2>{s.draft.label}</h2><p>{[CATEGORY_LABELS[s.draft.tags.category], ...s.draft.tags.colors, s.draft.tags.pattern].filter(Boolean).join(' · ')}</p><div className="status-options" aria-label="New piece availability">{(['AVAILABLE', 'LAUNDRY', 'UNAVAILABLE'] as const).map(status => <button key={status} disabled={!!s.busy} aria-pressed={s.draft!.status === status} onClick={() => s.setDraft({ ...s.draft!, status })}>{statusLabels[status]}</button>)}</div>
                <details className="photo-edit"><summary>Edit details</summary><label>Name<input value={s.draft.label} maxLength={80} disabled={!!s.busy} onChange={e => s.setDraft({ ...s.draft!, label: e.target.value })} /></label><label>Kind<select value={s.draft.tags.category} disabled={!!s.busy} onChange={e => { const tags = { ...s.draft!.tags, category: e.target.value as Category }; s.setDraft({ ...s.draft!, tags, label: autoLabel(tags) }); }}>{Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Colors<input defaultValue={s.draft.tags.colors.join(', ')} disabled={!!s.busy} onBlur={e => { const tags = { ...s.draft!.tags, colors: parseTagList(e.target.value) }; s.setDraft({ ...s.draft!, tags, label: autoLabel(tags) }); }} /></label><label>Pattern<input value={s.draft.tags.pattern ?? ''} maxLength={40} disabled={!!s.busy} onChange={e => s.setDraft({ ...s.draft!, tags: { ...s.draft!.tags, pattern: e.target.value.trim() || null } })} /></label><label>Style<input defaultValue={s.draft.tags.styles.join(', ')} disabled={!!s.busy} onBlur={e => s.setDraft({ ...s.draft!, tags: { ...s.draft!.tags, styles: parseTagList(e.target.value) } })} /></label><label>Occasions<input defaultValue={s.draft.tags.occasionHints.join(', ')} disabled={!!s.busy} onBlur={e => s.setDraft({ ...s.draft!, tags: { ...s.draft!.tags, occasionHints: parseTagList(e.target.value) } })} /></label></details>
                <button className="soft-button primary" disabled={!!s.busy || !s.draft.label.trim()} onClick={() => { void s.savePhoto(); }}>Save to wardrobe<Icon name="check" size={16} /></button></>}
            <details className="request-details"><summary>Photo & privacy details</summary><p>Saving approves the visible name, tags and availability. Selection and saving stay on this device. Cloud analysis is optional and cannot be recalled after sending.</p><p>{s.draft.photo.width} × {s.draft.photo.height}px · {s.draft.photo.mimeType} · {s.draft.photo.blob.size.toLocaleString()} bytes. Original metadata, filename, wardrobe and chat are excluded. Standard app identification and App Check accompany analysis.</p><p>Cloud model: {browserPhotoAIConfig()?.model ?? 'Not configured'}</p><pre>{PHOTO_INSTRUCTION}</pre><pre>{JSON.stringify(PHOTO_GENERATION_CONFIG, null, 2)}</pre></details>
          </div></section>}
          {s.confirmation && <section className="chat-confirmation" aria-label="Confirm wardrobe change"><p>{s.confirmation.kind === 'DELETE' ? `Remove ${s.confirmation.garment.label.toLowerCase()}?` : s.confirmation.kind === 'RENAME' ? `Rename this piece to “${s.confirmation.label}”?` : `Mark ${s.confirmation.garment.label.toLowerCase()} as ${statusLabels[s.confirmation.status].toLowerCase()}?`}</p><div><button className="soft-button primary" disabled={!!s.busy} onClick={() => { void s.confirmChange(); }}>Confirm</button><button className="text-button" disabled={!!s.busy} onClick={() => s.setConfirmation(null)}>Cancel</button></div></section>}
          {s.busy && <p className="chat-working" role="status"><span className="working-dot" />{s.busy}{s.canCancel && <button className="text-button" onClick={s.cancel}>Stop</button>}</p>}{s.error && <div className="chat-error" role="alert"><p>{s.error}</p>{s.canRetryOutfit && !s.busy && <button className="text-button" onClick={s.retryOutfit}>Try again</button>}{s.canRetryChat && !s.busy && <button className="text-button" onClick={s.retryChat}>Continue request</button>}</div>}<div ref={tail} />
        </div></div>
        <div className="composer-area">{s.chatStorageError && <p role="status">{s.chatStorageError}</p>}<form className="chat-composer" onSubmit={e => { e.preventDefault(); submit(); }}><button className="composer-attach icon-button" type="button" aria-label="Add a photo" onClick={attach} disabled={!!s.busy}><Icon name="plus" size={23} /></button><textarea ref={composer} aria-label="Message your stylist" rows={1} maxLength={1000} value={input} placeholder="Ask me anything about your wardrobe…" onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} /><button className="composer-send icon-button" aria-label="Send message" disabled={!!s.busy || !input.trim()}><Icon name="send" size={20} /></button></form></div>
      </>}
      <input ref={file} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a clothing photo" onChange={e => { const selectedFile = e.target.files?.[0]; e.target.value = ''; if (selectedFile) void s.selectPhoto(selectedFile); }} />
      <nav className="mobile-navigation" aria-label="Mobile navigation"><button aria-pressed={!s.wardrobeOpen} onClick={() => s.setWardrobeOpen(false)}><Icon name="chat" />Stylist</button><button aria-pressed={s.wardrobeOpen} onClick={() => s.setWardrobeOpen(true)}><Icon name="hanger" />Wardrobe</button></nav>
    </main>
    {boardProposal && <OutfitBoard key={boardProposal.id} proposal={boardProposal} garments={s.garments} repository={props.repository} onClose={() => setBoardProposal(null)} />}
    {visualization && <OutfitVisualization key={visualization.proposal.id} proposal={visualization.proposal} initialMode={visualization.mode} garments={s.garments} repository={props.repository} styling={props.styling ?? stylingGuide} tryOn={props.tryOn ?? personalTryOn} photo={photo} onClose={() => setVisualization(null)} />}
    <dialog className="stylist-settings" ref={dialog} aria-labelledby="settings-title" onCancel={() => setSettings(false)} onClose={() => setSettings(false)}><div className="settings-header"><h2 id="settings-title">A few things, tucked away.</h2><button className="icon-button" aria-label="Close settings" onClick={() => setSettings(false)}><Icon name="close" /></button></div><p>Your wardrobe is saved in this browser. Download a backup to keep a copy.</p>
      <section className="settings-section" aria-label="Appearance"><h3>Appearance</h3><div className="theme-options" aria-label="Color theme">{(['system', 'light', 'dark'] as const).map(theme => <button key={theme} aria-pressed={s.theme === theme} onClick={() => s.setTheme(theme)}>{theme === 'system' ? 'System' : theme === 'light' ? 'Light' : 'Dark'}</button>)}</div></section>
      {settings && <LocationSettings town={s.town} weather={props.weather} disabled={!!s.busy} saveTown={s.saveTown} />}
      {s.settingsError && <p role="status" className="settings-warning">{s.settingsError}</p>}
      <div className="settings-actions"><button onClick={() => { void exportData(); }} disabled={!!s.busy}>Download wardrobe backup<Icon name="arrow" size={16} /></button><button onClick={async () => { const result = await requestPersistentStorage(); setSettingsNotice(result.persisted ? 'This browser granted persistent storage.' : 'This browser uses best-effort storage. Keep a downloaded backup.'); }}>Ask browser to keep my wardrobe<Icon name="arrow" size={16} /></button></div>
      <details><summary>Privacy & connection details</summary><p>Clothing records and photos stay in this browser until you explicitly choose cloud analysis or a personal preview. Each Analyze photo action sends only that prepared photo to Google. Each optional personal preview requires review and approval of the selected person and garment photos before they are sent to Google. Personal photos and previews are not saved in the app; Save preview downloads a copy to your device. Chat, outfit reasoning and styling guides run on-device in supported desktop Chrome. Initial setup can download a model.</p><p>Weather searches send the requested town and its town-center coordinates to Open-Meteo. No device location or IP-location service is requested. Your default town and appearance are saved in this browser until changed here or deleted. This chat and its suggestions stay saved on this device until New chat or Delete everything. Up to 100 recent messages restore after reload. Personal try-on photos, generated previews, approvals and pending changes are never restored.</p><p>Last verified model source: {s.lastSource ?? 'No accepted model response yet'}.</p><OfflineStatus />{s.technicalError && <p>{s.technicalError}</p>}</details>
      <div className="settings-danger"><button className="text-button danger-text" disabled={!!s.busy} onClick={() => setDeletePrompt(true)}>Delete all my data</button>{deletePrompt && <div className="delete-data-prompt"><p>Delete your wardrobe, chat and saved settings? Downloaded backups will stay on your device.</p><button className="soft-button danger" disabled={!!s.busy} onClick={async () => { setBoardProposal(null); setVisualization(null); if (await s.deleteAll()) { setDeletePrompt(false); setSettings(false); setDetailId(null); setInput(''); } }}>Delete everything</button><button className="text-button" onClick={() => setDeletePrompt(false)}>Keep my data</button></div>}</div>
      {settingsNotice && <p role="status">{settingsNotice}</p>}
    </dialog>
    <dialog className="stylist-settings new-chat-dialog" ref={newChatDialog} aria-labelledby="new-chat-title" onCancel={() => setNewChatPrompt(false)} onClose={() => setNewChatPrompt(false)}><div className="settings-header"><h2 id="new-chat-title">Start a new chat?</h2></div><p>Your unsaved photo will be discarded. Your wardrobe and settings stay saved.</p><div className="new-chat-actions"><button className="soft-button" onClick={() => setNewChatPrompt(false)}>Keep chatting</button><button className="soft-button primary" onClick={startChat}>Start new chat</button></div></dialog>
  </div>;
}
function ForecastCard({ forecast: f }: { forecast: OutfitWeatherContext }) {
  return <aside className="forecast-card" aria-label="Town forecast"><Icon name="sun" size={23} /><div><strong>{f.town}</strong><span>{f.date}{f.localTime ? ` at ${f.localTime}` : ''} · {f.summary}</span><span>{forecastTemperature(f)} · {f.rainProbability}% chance of rain</span><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Forecast by Open-Meteo</a></div></aside>;
}
