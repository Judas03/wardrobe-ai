import { useEffect, useLayoutEffect, useState, type RefObject, type Dispatch, type SetStateAction } from 'react';
import type { Garment } from '../../domain/index.js';
import { activeClothingMentions, clothingMention, mentionQuery, type ClothingMention } from '../../ai/clothingMentions.js';
import { CATEGORY_LABELS } from '../wardrobe/tagUtils.js';
import { statusLabels } from './stylistTypes.js';
import { Icon } from './icons.js';

interface Props {
  value: string; onChange(value: string): void;
  onSubmit(text: string, mentions: ClothingMention[]): void;
  onAttach(): void; busy: boolean; garments: readonly Garment[];
  thumbnails: Record<string, string>; textareaRef: RefObject<HTMLTextAreaElement | null>;
  mentions: ClothingMention[]; setMentions: Dispatch<SetStateAction<ClothingMention[]>>;
}
export function ClothingComposer({ value, onChange, onSubmit, onAttach, busy, garments, thumbnails, textareaRef, mentions, setMentions }: Props) {
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [index, setIndex] = useState(0);
  useEffect(() => { setMentions(previous => activeClothingMentions(value, previous)); }, [value, setMentions]);
  useLayoutEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(120, Math.max(44, element.scrollHeight))}px`;
  }, [value, textareaRef]);
  const query = !dismissed && !busy ? mentionQuery(value, caret) : null;
  const matches = query ? garments.filter(item => [item.label, CATEGORY_LABELS[item.tags.category], ...item.tags.colors].join(' ').toLowerCase().includes(query.query)) : [];
  const activeIndex = Math.min(index, Math.max(0, matches.length - 1));
  function choose(garment: Garment) {
    if (!query) return;
    const mention = clothingMention(garment, garments);
    const next = value.slice(0, query.start) + mention.token + ' ' + value.slice(query.end);
    if (next.length > 1000 || (mentions.length >= 8 && !mentions.some(item => item.garmentId === garment.id))) return;
    setMentions(previous => [...previous.filter(item => item.token !== mention.token), mention]);
    onChange(next); setDismissed(true);
    const position = query.start + mention.token.length + 1;
    requestAnimationFrame(() => { textareaRef.current?.focus({ preventScroll: true }); textareaRef.current?.setSelectionRange(position, position); setCaret(position); });
  }
  function submit() { if (!busy && value.trim()) { onSubmit(value, activeClothingMentions(value, mentions)); setMentions([]); setDismissed(true); } }
  function mentionPiece() {
    const start = textareaRef.current?.selectionStart ?? value.length;
    const end = textareaRef.current?.selectionEnd ?? start;
    const before = value.slice(0, start);
    const insertion = before && !/\s$/.test(before) ? ' @' : '@';
    const next = before + insertion + value.slice(end);
    if (next.length > 1000) return;
    onChange(next); setDismissed(false); setIndex(0); setCaret(start + insertion.length);
    requestAnimationFrame(() => { textareaRef.current?.focus({ preventScroll: true }); textareaRef.current?.setSelectionRange(start + insertion.length, start + insertion.length); });
  }
  return <div className="clothing-composer">
    {query && <div className="clothing-mentions" id="clothing-mentions" role="listbox" aria-label="Mention a piece">
      <p>Choose a piece</p>
      {mentions.length >= 8 && <p role="status">Up to 8 pieces per message. Remove a mention to choose another.</p>}
      {!matches.length && <p role="status">{garments.length ? 'No matching pieces. Try another name.' : 'Add a piece to your wardrobe first.'}</p>}
      {matches.map((item, option) => <button type="button" role="option" id={`clothing-mention-${option}`} aria-selected={option === activeIndex} key={item.id}
        disabled={mentions.length >= 8 && !mentions.some(mention => mention.garmentId === item.id)}
        onMouseDown={event => event.preventDefault()} onClick={() => choose(item)}>
        {thumbnails[item.id] ? <img src={thumbnails[item.id]} alt="" /> : <Icon name="hanger" />}
        <span><strong>{item.label}</strong><small>{CATEGORY_LABELS[item.tags.category]} · {statusLabels[item.availability]}</small></span>
      </button>)}
    </div>}
    <form className="chat-composer" onSubmit={event => { event.preventDefault(); submit(); }}>
      <button className="composer-attach icon-button" type="button" aria-label="Add a photo" title="Add a clothing photo" onClick={onAttach} disabled={busy}><Icon name="plus" size={21} /></button>
      <textarea ref={textareaRef} aria-label="Message your stylist" rows={1} maxLength={1000} value={value} placeholder="Ask your stylist…"
        aria-autocomplete="list" aria-controls={query ? 'clothing-mentions' : undefined} aria-expanded={!!query}
        aria-activedescendant={query && matches.length ? `clothing-mention-${activeIndex}` : undefined}
        onChange={event => { onChange(event.target.value); setCaret(event.target.selectionStart); setDismissed(false); setIndex(0); }}
        onSelect={event => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (query && event.key === 'Escape') { event.preventDefault(); setDismissed(true); return; }
          if (query && matches.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); setIndex((activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length); return; }
          if (query && matches.length && (event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) { event.preventDefault(); choose(matches[activeIndex]); return; }
          if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); submit(); }
        }} />
      <button className="composer-mention icon-button" type="button" aria-label="Mention a piece" title={garments.length ? 'Choose a piece from your wardrobe' : 'Add clothes to choose a piece'} onClick={mentionPiece} disabled={busy || !garments.length}><Icon name="hanger" size={20} /></button>
      <button className="composer-send icon-button" aria-label="Send message" disabled={busy || !value.trim()}><Icon name="send" size={20} /></button>
    </form>
  </div>;
}
