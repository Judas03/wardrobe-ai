import type { ReactNode } from 'react';
import type { Garment } from '../../domain/index.js';
import { Icon } from './icons.js';

export function StylistWelcome({ garments, nickname, busy, photo, onToday, onAttach, onGuide }: {
  garments: readonly Garment[]; nickname?: string; busy: boolean;
  photo(garment: Garment): ReactNode;
  onToday(): void; onAttach(): void; onGuide(): void;
}) {
  return <section className="stylist-welcome" aria-labelledby="welcome-title">
    <div className={garments.length ? 'welcome-art welcome-with-clothes' : 'welcome-art'} aria-hidden="true">
      {garments.slice(0, 3).map(garment => <div className="welcome-piece" key={garment.id}>{photo(garment)}</div>)}
      <span className="art-rose" /><span className="art-sage" /><span className="art-hanger"><Icon name="hanger" size={64} /></span><span className="art-spark">✳</span>
    </div>
    <h1 id="welcome-title">{nickname ? `What’s the plan, ${nickname}?` : garments.length ? 'What’s the plan today?' : 'Your clothes. Your next outfit.'}</h1>
    <p>{garments.length ? 'Tell me where you’re going. We’ll find something to wear.' : 'Add a top and bottom, or a one-piece, to get started.'}</p>
    <div className="starter-prompts">
      {!!garments.length && <button className="starter-primary" onClick={onToday} disabled={busy}>Dress me for today<Icon name="arrow" size={17} /></button>}
      <button className={!garments.length ? 'starter-primary' : ''} onClick={onAttach} disabled={busy}>{garments.length ? 'Add a new piece' : 'Add your first piece'}<Icon name="plus" size={17} /></button>
    </div>
    <button className="text-button welcome-guide-link" aria-haspopup="dialog" onClick={onGuide}>How it works</button>
  </section>;
}
