import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react';

/* ---------------- Button ---------------- */
type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
};

const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-55 active:translate-y-[0.5px]';

const buttonVariants: Record<string, string> = {
  primary: 'bg-ink text-cream hover:bg-graphite shadow-soft',
  gold: 'bg-champagne text-ink hover:bg-champagne-soft shadow-soft',
  secondary: 'border border-ink/15 bg-white text-ink hover:border-ink/35 hover:bg-sand/60',
  ghost: 'text-ink/70 hover:bg-sand hover:text-ink',
  danger: 'border border-danger/25 bg-danger/5 text-danger hover:bg-danger/10',
};

const buttonSizes: Record<string, string> = {
  sm: 'px-3.5 py-2 text-[0.82rem]',
  md: 'px-5 py-2.5 text-sm',
  lg: 'px-7 py-3.5 text-[0.95rem]',
};

export function Button({ variant = 'primary', size = 'md', loading, icon, className = '', children, disabled, ...rest }: ButtonProps) {
  return (
    <button className={`${buttonBase} ${buttonVariants[variant]} ${buttonSizes[size]} ${className}`} disabled={disabled || loading} {...rest}>
      {loading ? <Spinner className="h-4 w-4" /> : icon}
      {children}
    </button>
  );
}

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/* ---------------- Surfaces ---------------- */
export function Card({ className = '', children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`card-surface ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function CardHeader({ title, subtitle, action, className = '' }: { title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-5 py-4 sm:px-6 ${className}`}>
      <div>
        <h3 className="font-display text-xl leading-tight">{title}</h3>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function SectionHeading({ eyebrow, title, subtitle, align = 'left' }: { eyebrow?: string; title: React.ReactNode; subtitle?: React.ReactNode; align?: 'left' | 'center' }) {
  return (
    <div className={align === 'center' ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}>
      {eyebrow ? <p className="eyebrow mb-3">{eyebrow}</p> : null}
      <h2 className="display-2 text-balance">{title}</h2>
      {subtitle ? <p className="mt-4 text-[1.02rem] leading-relaxed text-muted">{subtitle}</p> : null}
    </div>
  );
}

/* ---------------- Form ---------------- */
export function Field({ label, hint, error, required, children, htmlFor }: { label: string; hint?: string; error?: string | null; required?: boolean; children: React.ReactNode; htmlFor?: string }) {
  const generated = useId();
  const id = htmlFor || generated;
  const control = React.isValidElement(children)
    ? React.cloneElement(children as React.ReactElement<{ id?: string }>, {
        id: (children as React.ReactElement<{ id?: string }>).props.id ?? id,
      })
    : children;
  return (
    <div>
      <label className="label" htmlFor={id}>
        {label} {required ? <span className="text-champagne">*</span> : null}
      </label>
      {control}
      {error ? <p className="mt-1.5 text-xs text-danger">{error}</p> : hint ? <p className="mt-1.5 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className = '', ...rest }, ref) {
  return <input ref={ref} className={`input ${className}`} {...rest} />;
});

/**
 * Password field with a show/hide toggle and the keyboard hints a password needs: no
 * autocapitalisation, no autocorrect, no spellcheck. Without these an Android keyboard can
 * change what the user typed, and a password they cannot see becomes a password they cannot use.
 */
export function PasswordInput({ className = '', ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input
        {...rest}
        type={shown ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={`input pr-[4.5rem] ${className}`}
      />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg px-2.5 py-1 text-xs font-medium text-ink/60 hover:bg-sand"
        aria-label={shown ? 'Hide password' : 'Show password'}
      >
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

/**
 * Which build is this? Inside the Android app it reads the native version through Capacitor,
 * which is the number a support conversation actually needs. In a browser it shows the deployed
 * web commit instead.
 */
export function BuildLine({ className = '' }: { className?: string }) {
  const [native, setNative] = React.useState<string | null>(null);
  const [web, setWeb] = React.useState<string | null>(null);
  React.useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { Capacitor } = await import('@capacitor/core');
        if (Capacitor.isNativePlatform()) {
          const { App } = await import('@capacitor/app');
          const info = await App.getInfo();
          if (alive) setNative(`${info.version} (${info.build})`);
        }
      } catch {
        /* a browser, or the plugin is absent: the web commit is enough */
      }
      try {
        const res = await fetch('/api/public/site');
        if (res.ok) {
          const body = await res.json();
          if (alive && body && body.build) setWeb(String(body.build));
        }
      } catch {
        /* offline: show nothing rather than something wrong */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  const parts = [native ? `Android app ${native}` : null, web ? `web ${web}` : null].filter(Boolean) as string[];
  if (!parts.length) return null;
  return <p className={`text-xs text-muted/70 ${className}`}>{parts.join(' · ')}</p>;
}

export function Textarea({ className = '', ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`input min-h-[104px] resize-y ${className}`} {...rest} />;
}

export function Select({ className = '', children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`input appearance-none bg-[url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='none' stroke='%238C8579' stroke-width='1.6'%3E%3Cpath d='m4 6 4 4 4-4'/%3E%3C/svg%3E")] bg-[right_0.9rem_center] bg-no-repeat pr-10 ${className}`} {...rest}>
      {children}
    </select>
  );
}

export function Checkbox({ label, checked, onChange, disabled }: { label: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 text-sm">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-hairline text-ink accent-ink" />
      <span className="text-ink/80">{label}</span>
    </label>
  );
}

/* ---------------- Feedback ---------------- */
export function Badge({ children, tone, className = '' }: { children: React.ReactNode; tone?: string; className?: string }) {
  const map: Record<string, string> = {
    active: 'bg-success/10 text-success border-success/20',
    trialing: 'bg-champagne/15 text-[#8a6d2f] border-champagne/30',
    verified: 'bg-success/10 text-success border-success/20',
    submitted: 'bg-champagne/15 text-[#8a6d2f] border-champagne/30',
    pending: 'bg-champagne/15 text-[#8a6d2f] border-champagne/30',
    rejected: 'bg-danger/10 text-danger border-danger/20',
    expired: 'bg-danger/10 text-danger border-danger/20',
    suspended: 'bg-danger/10 text-danger border-danger/20',
    neutral: 'bg-sand text-ink/60 border-hairline',
  };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.7rem] font-medium uppercase tracking-[0.08em] ${map[tone || 'neutral'] || map.neutral} ${className}`}>
      {children}
    </span>
  );
}

export function Alert({ tone = 'info', title, children, action }: { tone?: 'info' | 'warn' | 'danger' | 'success'; title?: string; children?: React.ReactNode; action?: React.ReactNode }) {
  const tones: Record<string, string> = {
    info: 'border-hairline bg-sand/70 text-ink',
    warn: 'border-champagne/40 bg-champagne/10 text-[#6d5423]',
    danger: 'border-danger/25 bg-danger/5 text-danger',
    success: 'border-success/25 bg-success/5 text-success',
  };
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm ${tones[tone]}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {title ? <p className="font-medium">{title}</p> : null}
          {children ? <div className={`${title ? 'mt-1' : ''} leading-relaxed opacity-90`}>{children}</div> : null}
        </div>
        {action}
      </div>
    </div>
  );
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: string; action?: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-hairline bg-sand/30 px-6 py-14 text-center">
      {icon ? <div className="mb-4 text-champagne">{icon}</div> : null}
      <p className="font-display text-xl">{title}</p>
      {description ? <p className="mt-2 max-w-md text-sm leading-relaxed text-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} />;
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'gold' }) {
  return (
    <div className="rounded-2xl border border-hairline bg-white p-5 shadow-soft">
      <p className="text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-muted">{label}</p>
      <p className={`mt-2 font-display text-3xl leading-none ${tone === 'gold' ? 'text-[#8a6d2f]' : ''}`}>{value}</p>
      {hint ? <p className="mt-2 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

/* ---------------- Modal ---------------- */
export function Modal({ open, onClose, title, children, footer, width = 'max-w-lg' }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; footer?: React.ReactNode; width?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <div className={`w-full ${width} animate-rise rounded-t-3xl bg-white shadow-lift sm:rounded-2xl`}>
        <div className="flex items-center justify-between border-b border-hairline px-5 py-4">
          <h3 className="font-display text-xl">{title}</h3>
          <button onClick={onClose} className="rounded-lg p-2 text-muted hover:bg-sand hover:text-ink" aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 3l10 10M13 3L3 13" /></svg>
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-5">{children}</div>
        {footer ? <div className="flex flex-wrap justify-end gap-3 border-t border-hairline px-5 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}

/* ---------------- Toasts ---------------- */
type Toast = { id: number; message: string; tone: 'success' | 'error' | 'info' };
const ToastCtx = createContext<{ push: (message: string, tone?: Toast['tone']) => void }>({ push: () => {} });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  const value = useMemo(() => ({ push }), [push]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto animate-rise rounded-xl border px-4 py-3 text-sm shadow-lift ${t.tone === 'success' ? 'border-success/25 bg-white text-success' : t.tone === 'error' ? 'border-danger/25 bg-white text-danger' : 'border-hairline bg-white text-ink'}`}>
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------- Misc ---------------- */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-hairline bg-white p-1">
      {tabs.map((t) => (
        <button key={t.key} onClick={() => onChange(t.key)} className={`rounded-lg px-3.5 py-1.5 text-[0.82rem] font-medium transition ${value === t.key ? 'bg-ink text-cream' : 'text-ink/60 hover:text-ink'}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ value, label = 'Copy' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? 'Copied' : label}
    </Button>
  );
}
