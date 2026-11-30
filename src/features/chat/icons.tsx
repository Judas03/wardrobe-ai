import type { CSSProperties } from 'react';
export function Icon({ name, size = 20, style }: { name: 'chat' | 'hanger' | 'person' | 'search' | 'edit' | 'chevron-down' | 'plus' | 'send' | 'settings' | 'close' | 'sun' | 'moon' | 'new-chat' | 'check' | 'arrow' | 'photo' | 'trash'; size?: number; style?: CSSProperties }) {
  const paths = {
    chat: <path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2Z" />,
    person: <><circle cx="12" cy="7" r="4" /><path d="M4 21v-2a8 8 0 0 1 16 0v2" /></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
    edit: <><path d="m14 4 6 6M4 20l5-1L21 7l-5-5L4 14l-1 7Z" /></>,
    'chevron-down': <path d="m6 9 6 6 6-6" />,
    hanger: <><path d="M9 6a3 3 0 1 1 5 2.2L12 10v2L3 18a1 1 0 0 0 .6 2h16.8a1 1 0 0 0 .6-2l-9-6" /></>,
    plus: <path d="M12 5v14M5 12h14" />,
    moon: <path d="M20.5 13A8.5 8.5 0 0 1 11 3.5 8.5 8.5 0 1 0 20.5 13Z" />,
    'new-chat': <><path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M15 4l5 5M10 14l1-5 7-7 4 4-7 7-5 1Z" /></>,
    send: <path d="m5 11 7-7 7 7M12 4v16" />,
    settings: <><path d="M4 7h16M4 17h16" /><circle cx="9" cy="7" r="3" fill="currentColor" stroke="none" /><circle cx="15" cy="17" r="3" fill="currentColor" stroke="none" /></>,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    arrow: <path d="m9 5 7 7-7 7" />,
    photo: <><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8" cy="8" r="1.5" /><path d="m3 17 5-5 4 4 4-6 5 6" /></>,
    trash: <><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style}>{paths[name]}</svg>;
}
