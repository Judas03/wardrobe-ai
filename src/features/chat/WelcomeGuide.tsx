import { useEffect, useRef, useState } from 'react';
import { Icon } from './icons.js';
import './welcomeGuide.css';

export const WELCOME_GUIDE_KEY = 'wardrobe-welcome-v1';

export function hasSeenWelcome() {
  try { return localStorage.getItem(WELCOME_GUIDE_KEY) === 'seen'; }
  catch { return false; }
}

export function rememberWelcome() {
  try { localStorage.setItem(WELCOME_GUIDE_KEY, 'seen'); }
  catch { /* The guide still dismisses for this visit when storage is blocked. */ }
}

const steps = [
  { title: 'More outfits. From what you own.', text: 'A personal stylist for your real wardrobe. Save your clothes, then find something to wear for whatever’s ahead.' },
  { title: 'Start with a few favourites.', text: 'Add a clothing photo, review the details, and save. A top and bottom, or a one-piece, is enough to start.' },
  { title: 'Tell us where you’re going.', text: 'Ask your stylist for an outfit from your saved clothes. Add your town for the weather, or personalize your style whenever you like.' },
];

export function WelcomeGuide({ hasClothes, onDismiss, onStart }: { hasClothes: boolean; onDismiss: () => void; onStart: () => void }) {
  const [step, setStep] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  useEffect(() => { heading.current?.focus(); }, [step]);
  return <dialog ref={dialog} className="welcome-guide" aria-labelledby="welcome-guide-title" aria-describedby="welcome-guide-copy" onCancel={onDismiss} onClose={() => { if (!dialog.current?.open) onDismiss(); }}>
    <div className="guide-top"><span className="guide-brand"><Icon name="hanger" size={22} />wardrobe.</span><button className="text-button" onClick={onDismiss}>Skip intro</button></div>
    <div className="guide-scroll">
      <div className="guide-illustration" data-step={step} aria-hidden="true">
        <div className="guide-clothes">
          <div className="guide-garment guide-shirt"><svg viewBox="0 0 140 170" fill="none"><path d="m43 22-31 19 17 35 20-10v84h42V66l20 10 17-35-31-19-13 9H56Z" fill="currentColor" /><path d="M56 30q14 18 28 0M70 47v91M56 83h11" stroke="var(--surface)" strokeWidth="2" /></svg></div>
          <div className="guide-garment guide-trousers"><svg viewBox="0 0 140 170" fill="none"><path d="M37 22h66l8 128H77l-7-87-7 87H29Z" fill="currentColor" /><path d="M37 36h66M70 24v39M42 40l-2 18m58-18 2 18" stroke="var(--surface)" strokeWidth="2" /></svg></div>
        </div>
        {step === 1 && <span className="guide-review"><Icon name="check" size={18} />Review, then save</span>}
        {step === 2 && <div className="guide-conversation"><span>Dinner with friends, something relaxed.</span><span><Icon name="hanger" size={16} />Let’s put a look together.</span></div>}
      </div>
      <div className="guide-copy"><h2 ref={heading} tabIndex={-1} id="welcome-guide-title">{steps[step].title}</h2><p id="welcome-guide-copy">{steps[step].text}</p>
        {step === 1 && <p className="guide-privacy">You choose whether to send a photo for AI analysis.</p>}
        {step === 2 && <p className="guide-privacy">AI outfit chat runs in supported desktop Chrome. Add and organize your clothes on phone or laptop.</p>}
      </div>
    </div>
    <footer className="guide-footer"><div className="guide-progress" role="img" aria-label={`Step ${step + 1} of 3`}>{steps.map((_, index) => <span key={index} data-active={index === step} />)}</div><div className="guide-actions">{step > 0 && <button className="text-button" onClick={() => setStep(step - 1)}>Back</button>}<button className="soft-button primary" onClick={() => step < 2 ? setStep(step + 1) : onStart()}>{step === 0 ? 'Show me how' : step === 1 ? 'Next' : hasClothes ? 'Open my wardrobe' : 'Add your first piece'}<Icon name={step === 2 && !hasClothes ? 'plus' : 'arrow'} size={17} /></button></div></footer>
  </dialog>;
}
