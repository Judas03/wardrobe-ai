import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PHOTO_GENERATION_CONFIG, PHOTO_INSTRUCTION } from '../../ai/photoProtocol.js';
import { browserPhotoAIConfig } from '../../ai/browserConfig.js';
import { OfflineStatus } from '../../pwa/OfflineStatus.js';
import { requestPersistentStorage } from '../../pwa/storagePersistence.js';
import { CATEGORY_LABELS, parseTagList } from '../wardrobe/tagUtils.js';
import { forecastTemperature, townLabel } from '../../weather/weather.js';
import { type Category, type Garment, type OutfitProposal, type OutfitWeatherContext } from '../../domain/index.js';
import { personalTryOn, stylingGuide } from '../../ai/index.js';
import { OutfitVisualization } from '../outfits/OutfitVisualization.js';
import { OutfitBoard } from '../outfits/OutfitBoard.js';
import { OutfitSuggestionCard } from '../outfits/OutfitSuggestionCard.js';
import { autoLabel } from './autoLabel.js';
import { Icon } from './icons.js';
import { statusLabels, type StylistProps } from './stylistTypes.js';
import { useStylist } from './useStylist.js';
import { DEMO_WARDROBE_COUNT, DEMO_PHOTO_CREDITS_URL } from '../wardrobe/demoWardrobe.js';
import { useThumbnails } from './useThumbnails.js';
import { ClothingComposer } from './ClothingComposer.js';
import { clothingMention, type ClothingMention } from '../../ai/clothingMentions.js';
import { LocationSettings } from './LocationSettings.js';
import { PersonalizationSettings } from './PersonalizationSettings.js';
import { PieceDetailsDialog } from '../wardrobe/PieceDetailsDialog.js';
import { ActiveWear, WearConfirmation, WearFeedback, WearHistory } from './WearCards.js';
import { WelcomeGuide, hasSeenWelcome, rememberWelcome, WELCOME_GUIDE_KEY } from './WelcomeGuide.js';
import { StylistWelcome } from './StylistWelcome.js';
import { BackupSettings } from './BackupSettings.js';
import './stylist.css';
import './refinements.css';
import './experience.css';

export function AssistantWorkspace(props: StylistProps) {
  const s = useStylist(props);
  const thumbnails = useThumbnails(props.repository, s.garments);
  const [input, setInput] = useState('');
  const [mentions, setMentions] = useState<ClothingMention[]>([]);
  const [settings, setSettings] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const welcomeChecked = useRef(false);
  const [personalization, setPersonalization] = useState(false);
  const [boardProposal, setBoardProposal] = useState<OutfitProposal | null>(null);
  const [visualization, setVisualization] = useState<{ proposal: OutfitProposal; mode: 'guide' | 'personal' } | null>(null);
  const [deletePrompt, setDeletePrompt] = useState(false);
  const [newChatPrompt, setNewChatPrompt] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [showJump, setShowJump] = useState(false);
  const followLatest = useRef(true);
  const chatScroll = useRef<HTMLDivElement>(null);
  const photoCard = useRef<HTMLElement>(null);
  const jumpShown = useRef(false);
  const detailOpener = useRef<HTMLButtonElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const newChatDialog = useRef<HTMLDialogElement>(null);
  const personalizationDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!s.wardrobeReady || welcomeChecked.current) return;
    welcomeChecked.current = true;
    if (!hasSeenWelcome() && !s.garments.length && !s.messages.length && !s.wearHistory.length && !s.draft && !s.busy) setWelcomeOpen(true);
  }, [s.wardrobeReady, s.garments.length, s.messages.length, s.wearHistory.length, s.draft, s.busy]);
  function dismissWelcome() { rememberWelcome(); setWelcomeOpen(false); }
  function startFromWelcome() {
    dismissWelcome();
    if (s.garments.length) s.setWardrobeOpen(true);
    else { s.setWardrobeOpen(false); attach(); }
  }
  useLayoutEffect(() => {
    const element = chatScroll.current;
    if (element && followLatest.current && !s.draft) element.scrollTop = element.scrollHeight;
  }, [s.messages.length, s.cloudReview, s.confirmation, s.townChoices.length, s.wearConfirmation?.id, s.finishReview?.id, s.activeWears.length, s.feedbackWearId]);
  useLayoutEffect(() => {
    const element = chatScroll.current;
    const card = photoCard.current;
    if (element && card && s.draft) element.scrollTop += card.getBoundingClientRect().top - element.getBoundingClientRect().top - 12;
  }, [s.draft?.stage]);
  useEffect(() => { if (settings && !dialog.current?.open) dialog.current?.showModal(); if (!settings && dialog.current?.open) dialog.current.close(); }, [settings]);
  useEffect(() => { const element = personalizationDialog.current; if (personalization && !element?.open) element?.showModal(); if (!personalization && element?.open) element.close(); }, [personalization]);
  useEffect(() => { if (newChatPrompt && !newChatDialog.current?.open) newChatDialog.current?.showModal(); if (!newChatPrompt && newChatDialog.current?.open) newChatDialog.current.close(); }, [newChatPrompt]);
  useEffect(() => { const update = () => setOnline(navigator.onLine); window.addEventListener('online', update); window.addEventListener('offline', update); return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update); }; }, []);
  function attach() { followLatest.current = true; file.current?.click(); }
  function jumpToLatest() {
    followLatest.current = true; jumpShown.current = false; setShowJump(false);
    const element = chatScroll.current;
    element?.scrollTo({ top: element.scrollHeight, behavior: 'instant' });
  }
  function startChat() {
    if (!s.canCancel) return;
    followLatest.current = true; jumpShown.current = false; setShowJump(false);
    s.clearChat(); s.setWardrobeOpen(false); setInput(''); setMentions([]); setDetailId(null); setSettings(false); setPersonalization(false); setNewChatPrompt(false); setBoardProposal(null); setVisualization(null);
    requestAnimationFrame(() => composer.current?.focus({ preventScroll: true }));
  }
  function submit(text = input, selectedMentions: ClothingMention[] = []) { if (!text.trim() || s.busy) return; followLatest.current = true; jumpShown.current = false; setShowJump(false); setInput(''); setMentions([]); s.setWardrobeOpen(false); void s.send(text, true, selectedMentions); composer.current?.focus({ preventScroll: true }); }
  async function exportData() {
    const result = await props.repository.exportLocalData({ schemaVersion: 1, town: s.town, theme: s.theme });
    if (!result.ok) { setSettingsNotice(result.error.code === 'INVALID_INPUT' ? 'This backup exceeds the supported 256 MiB limit. Nothing was downloaded.' : 'The backup couldn’t be created. Please try again.'); return; }
    const url = URL.createObjectURL(result.value); const a = document.createElement('a'); a.href = url; a.download = 'my-wardrobe.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); setSettingsNotice('Your backup was downloaded with clothes, photos, wear history, ratings, personalization, town and appearance. Keep it private.');
  }
  const selected = s.garments.find(item => item.id === detailId);
  const searchWords = search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const filtering = filter !== 'ALL' || category !== 'ALL' || searchWords.length > 0;
  const visibleGarments = s.garments.filter(garment => {
    const description = [garment.label, CATEGORY_LABELS[garment.tags.category], ...garment.tags.colors, ...garment.tags.styles, garment.tags.pattern ?? '', ...garment.tags.occasionHints].join(' ').toLocaleLowerCase();
    return (filter === 'ALL' || garment.availability === filter) && (category === 'ALL' || garment.tags.category === category) && searchWords.every(word => description.includes(word));
  });
  function resetFilters() { setSearch(''); setCategory('ALL'); setFilter('ALL'); }

  function photo(garment: Garment) {
    return thumbnails[garment.id] ? <img src={thumbnails[garment.id]} alt={garment.label} loading="lazy" decoding="async" /> : <span className="piece-placeholder"><Icon name="hanger" size={34} /></span>;
  }
  const activeWearCards = s.activeWears.map(({ wear }) => <ActiveWear key={wear.id} wear={wear} garments={s.garments} photo={photo} busy={!!s.busy} reviewing={s.finishReview?.id === wear.id} onBeginFinish={() => s.beginFinish(wear)} onFinish={items => { void s.finishWear(items); }} onCancel={() => s.setFinishReview(null)} />);
  const feedbackEntry = s.wearHistory.find(entry => entry.wear.id === s.feedbackWearId);
  return <div className="stylist-app" data-view={s.wardrobeOpen ? 'wardrobe' : 'stylist'}>
    <aside className="stylist-sidebar">
      <a className="stylist-brand" href="#" onClick={e => { e.preventDefault(); s.setWardrobeOpen(false); }} aria-label="Wardrobe home"><span className="brand-mark"><Icon name="hanger" size={23} /></span><span>wardrobe<span className="brand-period">.</span></span></a>
      <p className="sidebar-note">A little help getting dressed.</p>
      <nav className="stylist-navigation" aria-label="Main navigation">
        <button aria-current={!s.wardrobeOpen && !personalization ? 'page' : undefined} className={!s.wardrobeOpen && !personalization ? 'selected' : ''} onClick={() => s.setWardrobeOpen(false)}><Icon name="chat" /><span>Your stylist</span></button>
        <button aria-label="Wardrobe" aria-current={s.wardrobeOpen && !personalization ? 'page' : undefined} className={s.wardrobeOpen && !personalization ? 'selected' : ''} onClick={() => s.setWardrobeOpen(true)}><Icon name="hanger" /><span>Wardrobe</span><span className="nav-count" aria-label={`${s.garments.length} pieces`}>{s.garments.length}</span></button>
        <button className={personalization ? 'selected' : ''} aria-haspopup="dialog" aria-expanded={personalization} onClick={() => setPersonalization(true)}><Icon name="person" /><span>Personalization</span></button>
      </nav>
      <div className="sidebar-bottom"><div className="sidebar-swatch"><span className="swatch-rose" /><span className="swatch-sage" /><span className="swatch-lilac" /></div><p>Your clothes. More possibilities.</p><button className="settings-nav" aria-haspopup="dialog" onClick={() => setWelcomeOpen(true)}><Icon name="chat" />Quick guide</button><button className="settings-nav" onClick={() => setSettings(true)}><Icon name="settings" />Settings</button></div>
    </aside>
    <main className="stylist-main">
      <header className="stylist-topbar"><div className="mobile-brand"><Icon name="hanger" /><span>wardrobe.</span></div><span className="desktop-page-title">{s.wardrobeOpen ? 'Your wardrobe' : 'Your personal stylist'}</span>
        <div className="topbar-actions"><button className="town-button" aria-label={s.town ? `Weather location: ${townLabel(s.town)}` : 'Choose your weather location'} onClick={() => setSettings(true)} disabled={!!s.busy} title={s.town ? `Saved town: ${townLabel(s.town)}` : 'Choose your weather location'}><Icon name="sun" size={18} /><span>{s.town ? s.town.name : 'Add a town'}</span></button><button className="new-chat-button" aria-label="New chat" title="New chat" disabled={!s.canCancel} onClick={() => setNewChatPrompt(true)}><Icon name="new-chat" size={18} /><span>New chat</span></button><button className="icon-button theme-toggle" aria-label={s.resolvedTheme === 'dark' ? 'Use light mode' : 'Use dark mode'} title={s.resolvedTheme === 'dark' ? 'Use light mode' : 'Use dark mode'} onClick={() => s.setTheme(s.resolvedTheme === 'dark' ? 'light' : 'dark')}><Icon name={s.resolvedTheme === 'dark' ? 'sun' : 'moon'} /></button><button className="icon-button mobile-settings" aria-label="Settings" onClick={() => setSettings(true)}><Icon name="settings" /></button></div>
      </header>
      {s.wardrobeOpen ? <section className="closet-view">
        <div className="closet-heading"><div><p className="closet-count">{s.garments.length} pieces · {s.garments.filter(g => g.availability === 'AVAILABLE').length} ready to wear</p><h1>Your wardrobe</h1></div><button className="soft-button primary" onClick={attach} disabled={!!s.busy}><Icon name="plus" size={17} />Add a piece</button></div>
        {activeWearCards}
        {s.error && <div className="chat-error" role="alert"><p>{s.error}</p></div>}
        {!!s.garments.length && <div className="closet-tools">
          <div className="closet-search-row"><div className="wardrobe-search" role="search"><Icon name="search" size={19} /><input aria-label="Search wardrobe" value={search} placeholder="Search clothes, colors or styles" onChange={event => setSearch(event.target.value)} />{search && <button className="icon-button" aria-label="Clear search" onClick={() => setSearch('')}><Icon name="close" size={16} /></button>}</div><label className="wardrobe-type"><span className="visually-hidden">Clothing type</span><select aria-label="Clothing type" value={category} onChange={event => setCategory(event.target.value)}><option value="ALL">All types</option>{Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><Icon name="chevron-down" size={17} /></label></div>
          <div className="closet-filters" aria-label="Filter clothes">{[['ALL', 'All pieces'], ['AVAILABLE', 'Ready to wear'], ['LAUNDRY', 'Laundry'], ['WEARING', 'Wearing'], ['UNAVAILABLE', 'Not available']].map(([value, label]) => <button key={value} aria-label={label} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}<span>{value === 'ALL' ? s.garments.length : s.garments.filter(item => item.availability === value).length}</span></button>)}</div>
          <div className="closet-results"><span aria-live="polite">{filtering ? `Showing ${visibleGarments.length} of ${s.garments.length} pieces` : 'Select a piece to view or edit.'}</span>{filtering && <button className="text-button" onClick={resetFilters}>Reset filters</button>}</div>
        </div>}
        {!s.garments.length ? <div className="closet-empty"><Icon name="hanger" size={58} /><h2>Start with one favourite.</h2><p>Add a clothing photo, or try {DEMO_WARDROBE_COUNT} real-photo pieces for every season: sport, dates, team dinners, beach days and hiking. Samples are saved in this browser and can be deleted individually.</p><div className="closet-empty-actions"><button className="soft-button primary" onClick={attach} disabled={!!s.busy}>Add your first piece</button><button className="soft-button" onClick={() => { void s.loadDemo(); }} disabled={!!s.busy || !s.wardrobeReady}>Load {DEMO_WARDROBE_COUNT} demo pieces</button></div></div>
          : !visibleGarments.length ? <div className="closet-empty closet-no-results"><Icon name="search" size={36} /><h2>No matching pieces</h2><p>Try another name, color, type or availability.</p><button className="soft-button" onClick={resetFilters}>Show all pieces</button></div> : <div className="closet-grid">{visibleGarments.map(g => <button className="closet-tile" key={g.id} onClick={event => { detailOpener.current = event.currentTarget; setDetailId(g.id); s.setSelectedGarmentId(g.id); s.setConfirmation(null); s.dismissError(); }}><div className="closet-image">{photo(g)}<span className="closet-edit-hint" aria-hidden="true"><Icon name="edit" size={15} /></span><span className={`clothing-dot ${g.availability.toLowerCase()}`} aria-label={statusLabels[g.availability]} /></div><span className="closet-name" title={g.label}>{g.label}</span><span className="closet-status">{statusLabels[g.availability]}</span></button>)}</div>}
        <div className="closet-demo-links">{!!s.garments.length && <button className="text-button" onClick={() => { void s.loadDemo(); }} disabled={!!s.busy || !s.wardrobeReady}>Add demo pieces</button>}<a href={DEMO_PHOTO_CREDITS_URL} target="_blank" rel="noreferrer">Demo photo credits</a></div>
        <WearHistory entries={s.wearHistory} garments={s.garments} photo={photo} busy={!!s.busy} onSave={s.saveFeedback} />

      </section> : <>
        <div className="chat-scroll" ref={chatScroll} aria-label="Conversation" onScroll={() => {
          const element = chatScroll.current;
          if (!element) return;
          const nearEnd = element.scrollHeight - element.scrollTop - element.clientHeight < 72;
          followLatest.current = nearEnd;
          const nextJump = !nearEnd && !!s.messages.length && !s.draft;
          if (jumpShown.current !== nextJump) { jumpShown.current = nextJump; setShowJump(nextJump); }
        }}><div className="chat-content">
          {!s.messages.length && !s.draft && !s.activeWears.length && <StylistWelcome garments={s.garments} nickname={s.personalProfile?.nickname} busy={!!s.busy} photo={photo}
            onToday={() => submit('Help me choose an outfit for today.')} onAttach={attach} onGuide={() => setWelcomeOpen(true)} onDemo={() => { void s.loadDemo(); }} />}
          <div className="chat-messages" role="log" aria-label="Chat messages" aria-live="polite" aria-relevant="additions">{s.messages.map(m => <article className={`chat-message ${m.role}`} key={m.id}>{m.role === 'assistant' && <span className="assistant-avatar"><Icon name="hanger" size={17} /></span>}<div className="message-content"><p className="message-text">{m.text}</p>
            {m.weather && <ForecastCard forecast={m.weather} />}
            {m.garmentId && s.garments.find(g => g.id === m.garmentId) && <div className="saved-piece-preview">{photo(s.garments.find(g => g.id === m.garmentId)!)}<span>{s.garments.find(g => g.id === m.garmentId)!.label}</span><Icon name="check" size={17} /></div>}
            {m.outfits?.output.kind === 'OUTFITS' && <div className="chat-outfits">{m.outfits.output.proposals.map((proposal, index) => <OutfitSuggestionCard key={proposal.id} proposal={proposal} index={index} garments={s.garments} busy={!!s.busy} photo={photo} onWear={() => s.proposeWear(proposal)} onBoard={() => setBoardProposal(proposal)} onGuide={() => setVisualization({ proposal, mode: 'guide' })} onPreview={() => setVisualization({ proposal, mode: 'personal' })} />)}{m.outfits.considered < m.outfits.totalAvailable && <small className="outfit-subset-note">Considering {m.outfits.considered} of {m.outfits.totalAvailable} ready-to-wear pieces.</small>}</div>}

          </div></article>)}</div>
          {activeWearCards}
          {s.wearConfirmation && <WearConfirmation proposal={s.wearConfirmation} garments={s.garments} photo={photo} busy={!!s.busy} onConfirm={() => { void s.confirmWear(); }} onCancel={() => s.setWearConfirmation(null)} />}
          {feedbackEntry && <div className="wear-card feedback-prompt"><WearFeedback key={feedbackEntry.wear.id} entry={feedbackEntry} busy={!!s.busy} onSave={s.saveFeedback} onDismiss={() => s.setFeedbackWearId(null)} /></div>}
          {!!s.townChoices.length && <div className="town-choices">{s.townChoices.map(t => <button className="soft-button" key={t.id} disabled={!!s.busy} onClick={() => s.chooseTown(t)}><Icon name="sun" size={16} /><span>{townLabel(t)}</span><Icon name="arrow" size={15} /></button>)}</div>}
          {s.pendingLocation?.kind === 'OUTFIT' && s.canSkipWeather && !s.busy && <button className="text-button skip-weather" onClick={s.skipWeather}>Choose an outfit without weather</button>}
          {s.draft && <section ref={photoCard} className="chat-photo-card" aria-label="Add a piece"><ol className="photo-progress" aria-label="Add a piece progress"><li data-complete="true"><Icon name="check" size={15} />Photo chosen</li><li aria-current="step">{s.draft.stage === 'consent' ? 'Choose details' : 'Review details'}</li><li>Save piece</li></ol><button className="icon-button photo-close" aria-label="Discard photo" onClick={s.clearPhoto} disabled={!!s.busy}><Icon name="close" /></button><img className="chat-photo-preview" src={s.draft.url} alt="Photo to add" /><div className="chat-photo-copy">
            {s.draft.stage === 'consent' ? <><h2>Let’s get to know this piece.</h2><p>Use AI to suggest details, or enter them yourself. You’ll review everything before saving.</p><p className="photo-disclosure">{online ? 'Only this photo is sent to Google for analysis.' : 'You’re offline. Add this piece without AI, or reconnect to analyze it.'}</p><div className="photo-card-actions"><button className="soft-button primary" disabled={!!s.busy || !online} onClick={s.analyzePhoto}>Analyze photo</button><button className="text-button" disabled={!!s.busy} onClick={s.manualPhoto}>Add without AI</button></div>{s.error && <p className="chat-error" role="alert">{s.error}</p>}</>
              : <><h2>{s.draft.label}</h2><p>{[CATEGORY_LABELS[s.draft.tags.category], ...s.draft.tags.colors, s.draft.tags.pattern].filter(Boolean).join(' · ')}</p><div className="status-options" aria-label="New piece availability">{(['AVAILABLE', 'LAUNDRY', 'UNAVAILABLE'] as const).map(status => <button key={status} disabled={!!s.busy} aria-pressed={s.draft!.status === status} onClick={() => s.setDraft({ ...s.draft!, status })}>{statusLabels[status]}</button>)}</div>
                <details className="photo-edit" open><summary>Edit details</summary><label>Name<input value={s.draft.label} maxLength={80} disabled={!!s.busy} onChange={e => s.setDraft({ ...s.draft!, label: e.target.value })} /></label><label>Kind<select value={s.draft.tags.category} disabled={!!s.busy} onChange={e => { const tags = { ...s.draft!.tags, category: e.target.value as Category }; const keepLabel = Boolean(s.draft!.label.trim() && s.draft!.label !== autoLabel(s.draft!.tags)); s.setDraft({ ...s.draft!, tags, label: keepLabel ? s.draft!.label : autoLabel(tags) }); }}>{Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Colors<input defaultValue={s.draft.tags.colors.join(', ')} disabled={!!s.busy} onBlur={e => { const tags = { ...s.draft!.tags, colors: parseTagList(e.target.value) }; const keepLabel = Boolean(s.draft!.label.trim() && s.draft!.label !== autoLabel(s.draft!.tags)); s.setDraft({ ...s.draft!, tags, label: keepLabel ? s.draft!.label : autoLabel(tags) }); }} /></label><label>Pattern<input value={s.draft.tags.pattern ?? ''} maxLength={40} disabled={!!s.busy} onChange={e => s.setDraft({ ...s.draft!, tags: { ...s.draft!.tags, pattern: e.target.value.trim() || null } })} /></label><label>Style<input defaultValue={s.draft.tags.styles.join(', ')} disabled={!!s.busy} onBlur={e => s.setDraft({ ...s.draft!, tags: { ...s.draft!.tags, styles: parseTagList(e.target.value) } })} /></label><label>Occasions<input defaultValue={s.draft.tags.occasionHints.join(', ')} disabled={!!s.busy} onBlur={e => s.setDraft({ ...s.draft!, tags: { ...s.draft!.tags, occasionHints: parseTagList(e.target.value) } })} /></label></details>
                <div className="photo-save-actions"><button className="soft-button primary" disabled={!!s.busy || !s.draft.label.trim()} onClick={() => { followLatest.current = true; jumpShown.current = false; setShowJump(false); void s.savePhoto(); }}>Save to wardrobe<Icon name="check" size={16} /></button><span>Saved on this device</span>{s.error && <p className="chat-error" role="alert">{s.error}</p>}</div></>}
            <details className="request-details"><summary>Photo & privacy details</summary><p>Saving approves the visible name, tags and availability. Selection and saving stay on this device. Cloud analysis is optional and cannot be recalled after sending.</p><p>{s.draft.photo.width} × {s.draft.photo.height}px · {s.draft.photo.mimeType} · {s.draft.photo.blob.size.toLocaleString()} bytes. Original metadata, filename, wardrobe and chat are excluded. Standard app identification and App Check accompany analysis.</p><p>Cloud model: {browserPhotoAIConfig()?.model ?? 'Not configured'}</p><pre>{PHOTO_INSTRUCTION}</pre><pre>{JSON.stringify(PHOTO_GENERATION_CONFIG, null, 2)}</pre></details>
          </div></section>}
          {s.confirmation && <section className="chat-confirmation" aria-label="Confirm wardrobe change"><p>{s.confirmation.kind === 'DELETE' ? `Remove ${s.confirmation.garment.label.toLowerCase()}?` : s.confirmation.kind === 'RENAME' ? `Rename this piece to “${s.confirmation.label}”?` : `Mark ${s.confirmation.garment.label.toLowerCase()} as ${statusLabels[s.confirmation.status].toLowerCase()}?`}</p><div><button className="soft-button primary" disabled={!!s.busy} onClick={() => { void s.confirmChange(); }}>Confirm</button><button className="text-button" disabled={!!s.busy} onClick={() => s.setConfirmation(null)}>Cancel</button></div></section>}
        {s.cloudReview && <section className="cloud-review" aria-label="Cloud request review" aria-live="polite"><h2>Try cloud help?</h2><p>The local model couldn’t complete this request reliably. Send the text shown below to Google for this request? This can use cloud quota. Photos, your saved profile and wear history are excluded.</p><p>Model: {s.cloudReview.model}. Approval expires after one minute. Each new cloud call needs a fresh approval.</p><details><summary>Review the exact text and settings</summary><pre>{JSON.stringify({ request: s.cloudReview.request, generationConfig: s.cloudReview.generationConfig }, null, 2)}</pre></details><div className="photo-card-actions"><button className="soft-button primary" disabled={!online} onClick={() => s.cloudReview?.decide(true)}>Use cloud for this request</button><button className="soft-button" onClick={() => s.cloudReview?.decide(false)}>Keep it local</button></div></section>}
          {s.busy && <p className="chat-working" role="status"><span className="working-dot" />{s.busy}{s.canCancel && <button className="text-button" onClick={s.cancel}>Stop</button>}</p>}{s.error && !s.draft && <div className="chat-error" role="alert"><p>{s.error}</p>{s.canRetryOutfit && !s.busy && <button className="text-button" onClick={s.retryOutfit}>Try again</button>}{s.canRetryChat && !s.busy && <button className="text-button" onClick={s.retryChat}>Continue request</button>}</div>}
        </div></div>
        <div className="composer-area"><p className="chat-retention-note">One chat is saved on this device. New chat replaces it.</p>{showJump && <button className="jump-to-latest soft-button" onClick={jumpToLatest}>Jump to latest<Icon name="chevron-down" size={16} /></button>}{s.chatStorageError && <p role="status">{s.chatStorageError}</p>}<ClothingComposer mentions={mentions} setMentions={setMentions} value={input} onChange={setInput} onSubmit={submit} onAttach={attach} busy={!!s.busy} garments={s.garments} thumbnails={thumbnails} textareaRef={composer} /></div>
      </>}
      <input ref={file} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" aria-label="Choose a clothing photo" onChange={e => { const selectedFile = e.target.files?.[0]; e.target.value = ''; if (selectedFile) void s.selectPhoto(selectedFile); }} />
      <nav className="mobile-navigation" aria-label="Mobile navigation"><button aria-pressed={!s.wardrobeOpen && !personalization} onClick={() => s.setWardrobeOpen(false)}><Icon name="chat" />Stylist</button><button aria-pressed={s.wardrobeOpen && !personalization} onClick={() => s.setWardrobeOpen(true)}><Icon name="hanger" /><span>Wardrobe</span></button><button aria-label="Personalization" aria-haspopup="dialog" aria-expanded={personalization} onClick={() => setPersonalization(true)}><Icon name="person" />Personalize</button></nav>
    </main>
    {welcomeOpen && <WelcomeGuide hasClothes={!!s.garments.length} onDismiss={dismissWelcome} onStart={startFromWelcome} />}
    {boardProposal && <OutfitBoard key={boardProposal.id} proposal={boardProposal} garments={s.garments} repository={props.repository} photo={photo} busy={!!s.busy}
      onWear={proposal => { setBoardProposal(null); s.proposeWear(proposal); }}
      onGuide={proposal => { setBoardProposal(null); setVisualization({ proposal, mode: 'guide' }); }}
      onClose={() => setBoardProposal(null)} />}
    {visualization && <OutfitVisualization key={visualization.proposal.id} proposal={visualization.proposal} initialMode={visualization.mode} garments={s.garments} repository={props.repository} styling={props.styling ?? stylingGuide} tryOn={props.tryOn ?? personalTryOn} photo={photo} onClose={() => setVisualization(null)} />}
    {selected && s.wardrobeOpen && <PieceDetailsDialog key={selected.id} garment={selected} photo={photo(selected)} busy={!!s.busy} canClose={s.canCancel} returnFocusTo={detailOpener.current} error={s.error} confirmation={s.confirmation}
      onPropose={change => s.propose(change, true)} onConfirm={() => { void s.confirmChange(); }} onCancel={() => s.setConfirmation(null)}
      onClose={() => { if (!s.canCancel) return; setDetailId(null); s.setConfirmation(null); }}
      onAsk={() => { const mention = clothingMention(selected, s.garments); s.setSelectedGarmentId(selected.id); setDetailId(null); s.setWardrobeOpen(false); setMentions([mention]); setInput(`About ${mention.token}: `); requestAnimationFrame(() => composer.current?.focus({ preventScroll: true })); }} />}
    <dialog className="stylist-settings" ref={dialog} aria-labelledby="settings-title" onCancel={() => setSettings(false)} onClose={() => { if (!dialog.current?.open) setSettings(false); }}><div className="settings-header"><h2 id="settings-title">Settings</h2><button className="icon-button" aria-label="Close settings" onClick={() => setSettings(false)}><Icon name="close" /></button></div><p>Your wardrobe is saved in this browser. Download a backup to keep a copy.</p>
      <section className="settings-section" aria-label="Appearance"><h3>Appearance</h3><div className="theme-options" aria-label="Color theme">{(['system', 'light', 'dark'] as const).map(theme => <button key={theme} aria-pressed={s.theme === theme} onClick={() => s.setTheme(theme)}>{theme === 'system' ? 'System' : theme === 'light' ? 'Light' : 'Dark'}</button>)}</div></section>
      {settings && <LocationSettings town={s.town} weather={props.weather} disabled={!!s.busy} saveTown={s.saveTown} />}
      {s.settingsError && <p role="status" className="settings-warning">{s.settingsError}</p>}
      <p>Backups include saved personalization and influence settings, clothing photos, wear history, ratings, town and appearance. Chat and try-on images are excluded.</p>
      <BackupSettings open={settings} disabled={!!s.busy || s.profileSaving || !s.wardrobeReady || !s.profileReady} hasWardrobe={!!s.garments.length || !!s.wearHistory.length} restore={s.restoreBackup} notice={setSettingsNotice} />
      <div className="settings-actions"><button aria-haspopup="dialog" onClick={() => { setSettings(false); setWelcomeOpen(true); }}>Quick guide<Icon name="arrow" size={16} /></button><button onClick={() => { void exportData(); }} disabled={!!s.busy}>Download wardrobe backup<Icon name="arrow" size={16} /></button><button onClick={async () => { const result = await requestPersistentStorage(); setSettingsNotice(result.persisted ? 'This browser granted persistent storage.' : 'This browser uses best-effort storage. Keep a downloaded backup.'); }}>Ask browser to keep my wardrobe<Icon name="arrow" size={16} /></button></div>
      <p><a href={`${import.meta.env.BASE_URL}privacy.html`} target="_blank" rel="noreferrer">Read the privacy policy draft</a></p><details><summary>Privacy & connection details</summary><p>Clothing records and photos stay in this browser until you explicitly choose cloud analysis or a personal preview. Each Analyze photo action sends only that prepared photo to Google. Each optional personal preview requires review and approval of the selected person and garment photos before they are sent to Google. Personal photos and previews are not saved in the app; Save preview downloads a copy to your device. Chat and outfit selection try the on-device model first. If it cannot complete a request reliably, you can review and approve each text-only cloud fallback. Exact text and settings appear before sending. Styling guides run on-device in supported desktop Chrome. Initial setup can download a model.</p><p>Weather searches send the requested town and its town-center coordinates to Open-Meteo. No device location or IP-location service is requested. Your profile, default town and appearance are saved in this browser until changed here or deleted. Profile details are used only by the local outfit stylist; photo analysis and personal previews do not receive them. Wardrobe backups include your profile. This chat and its suggestions stay saved on this device until New chat or Delete everything. Up to 100 recent messages restore after reload. Personal try-on photos, generated previews, approvals and pending changes are never restored.</p><p>Last verified model source: {s.lastSource ?? 'No accepted model response yet'}.</p><OfflineStatus />{s.technicalError && <p>{s.technicalError}</p>}</details>
      <div className="settings-danger"><button className="text-button danger-text" disabled={!!s.busy} onClick={() => setDeletePrompt(true)}>Delete all my data</button>{deletePrompt && <div className="delete-data-prompt"><p>Delete your wardrobe, chat and saved settings? Downloaded backups will stay on your device.</p><button className="soft-button danger" disabled={!!s.busy || s.profileSaving} onClick={async () => { setBoardProposal(null); setVisualization(null); if (await s.deleteAll()) { try { localStorage.removeItem(WELCOME_GUIDE_KEY); } catch { /* Storage can be blocked. */ } setDeletePrompt(false); setSettings(false); setDetailId(null); setInput(''); } }}>Delete everything</button><button className="text-button" onClick={() => setDeletePrompt(false)}>Keep my data</button></div>}</div>
      {settingsNotice && <p role="status">{settingsNotice}</p>}
    </dialog>
    <dialog className="stylist-settings personalization-dialog" ref={personalizationDialog} aria-labelledby="personalization-title" onCancel={() => setPersonalization(false)} onClose={() => { if (!personalizationDialog.current?.open) setPersonalization(false); }}><div className="settings-header"><h2 id="personalization-title">Personalization</h2><button className="icon-button" aria-label="Close personalization" onClick={() => setPersonalization(false)}><Icon name="close" /></button></div>
      {personalization && <PersonalizationSettings profile={s.personalProfile} disabled={!!s.busy} ready={s.profileReady} error={s.profileError} saving={s.profileSaving} onSave={s.saveProfile} onReload={s.reloadProfile} />}
    </dialog>
    <dialog className="stylist-settings new-chat-dialog" ref={newChatDialog} aria-labelledby="new-chat-title" onCancel={() => setNewChatPrompt(false)} onClose={() => { if (!newChatDialog.current?.open) setNewChatPrompt(false); }}><div className="settings-header"><h2 id="new-chat-title">Start a new chat?</h2></div><p>Only one chat is saved on this device. Starting a new chat deletes the current conversation and its suggestions. Your wardrobe and settings stay saved.</p>{s.draft && <p>Your unsaved photo will also be discarded.</p>}<div className="new-chat-actions"><button className="soft-button" onClick={() => setNewChatPrompt(false)}>Keep chatting</button><button className="soft-button primary" onClick={startChat}>Start new chat</button></div></dialog>
  </div>;
}
function ForecastCard({ forecast: f }: { forecast: OutfitWeatherContext }) {
  return <aside className="forecast-card" aria-label="Town forecast"><Icon name="sun" size={23} /><div><strong>{f.town}</strong><span>{f.date}{f.localTime ? ` at ${f.localTime}` : ''} · {f.summary}</span><span>{forecastTemperature(f)} · {f.rainProbability}% chance of rain</span><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Forecast by Open-Meteo</a></div></aside>;
}
