import type { SVGProps } from 'react';

export type IconName =
  | 'grid' | 'workflow' | 'approval' | 'activity' | 'shield' | 'plus' | 'arrow'
  | 'sparkles' | 'clock' | 'file' | 'settings' | 'logout' | 'menu' | 'close'
  | 'check' | 'alert' | 'database' | 'zap' | 'eye' | 'refresh' | 'trash'
  | 'send' | 'lock' | 'chevron' | 'copy' | 'play' | 'more'
  | 'search' | 'bookmark' | 'external' | 'flame' | 'news' | 'bot' | 'share' | 'rss' | 'calendar' | 'code';

export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" {...common} {...props}>
      {name === 'grid' && <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" /><rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>}
      {name === 'workflow' && <><rect x="3" y="3" width="6" height="6" rx="2" /><rect x="15" y="15" width="6" height="6" rx="2" /><path d="M9 6h5a3 3 0 0 1 3 3v6M15 18h-5a3 3 0 0 1-3-3V9" /><path d="m15 3 3 3-3 3" /></>}
      {name === 'approval' && <><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></>}
      {name === 'activity' && <path d="M3 12h4l3-8 4 16 3-8h4" />}
      {name === 'shield' && <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></>}
      {name === 'plus' && <path d="M12 5v14M5 12h14" />}
      {name === 'arrow' && <><path d="M5 12h14M13 6l6 6-6 6" /></>}
      {name === 'sparkles' && <><path d="m12 3 1.7 4.3L18 9l-4.3 1.7L12 15l-1.7-4.3L6 9l4.3-1.7L12 3z" /><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15zM5 3l.6 1.4L7 5l-1.4.6L5 7l-.6-1.4L3 5l1.4-.6L5 3z" /></>}
      {name === 'clock' && <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>}
      {name === 'file' && <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h6" /></>}
      {name === 'settings' && <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z" /></>}
      {name === 'logout' && <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5" /></>}
      {name === 'menu' && <path d="M4 6h16M4 12h16M4 18h16" />}
      {name === 'close' && <path d="m6 6 12 12M18 6 6 18" />}
      {name === 'check' && <path d="m5 12 4 4L19 6" />}
      {name === 'alert' && <><path d="M10.3 3.7 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></>}
      {name === 'database' && <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>}
      {name === 'zap' && <path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z" />}
      {name === 'eye' && <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>}
      {name === 'refresh' && <><path d="M20 11a8 8 0 0 0-14.9-4L3 10" /><path d="M3 4v6h6M4 13a8 8 0 0 0 14.9 4L21 14" /><path d="M21 20v-6h-6" /></>}
      {name === 'trash' && <><path d="M3 6h18M8 6V4h8v2M19 6l-1 15H6L5 6M10 11v6M14 11v6" /></>}
      {name === 'send' && <><path d="m22 2-7 20-4-9-9-4 20-7z" /><path d="M22 2 11 13" /></>}
      {name === 'lock' && <><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></>}
      {name === 'chevron' && <path d="m9 18 6-6-6-6" />}
      {name === 'copy' && <><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>}
      {name === 'play' && <path d="m8 5 11 7-11 7V5z" />}
      {name === 'more' && <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>}
      {name === 'search' && <><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>}
      {name === 'bookmark' && <><path d="M6 3h12v18l-6-4-6 4z" /></>}
      {name === 'external' && <><path d="M14 4h6v6M20 4 10 14M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4" /></>}
      {name === 'flame' && <><path d="M12 22c4.4 0 7-2.8 7-6.5 0-2.6-1.6-4.3-3-6C14.8 8 13.5 6.2 13.7 3c-3 1.8-5.5 5-5.9 8-.9-.7-1.4-1.6-1.7-2.8C5.4 9.8 5 11.4 5 13.2 5 17.4 7.6 22 12 22z" /></>}
      {name === 'news' && <><path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 8h2a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H7M7 9h7M7 12h7M7 15h4" /></>}
      {name === 'bot' && <><rect x="4" y="8" width="16" height="11" rx="2" /><path d="M12 8V4M12 4h.01M8.5 13h.01M15.5 13h.01M9.5 17h5M4 13H2M22 13h-2" /></>}
      {name === 'share' && <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></>}
      {name === 'rss' && <><path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16" /><path d="M5 20h.01" /></>}
      {name === 'calendar' && <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>}
      {name === 'code' && <><path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14" /></>}
    </svg>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500 text-white shadow-lg shadow-indigo-500/20">
        <Icon name="shield" className="h-5 w-5" />
      </div>
      {!compact && <div><div className="text-[17px] font-bold tracking-tight text-white">FlowGuard</div><div className="text-[10px] font-medium uppercase tracking-[0.18em] text-slate-400">Controlled automation</div></div>}
    </div>
  );
}
