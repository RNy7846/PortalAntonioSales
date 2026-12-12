import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from "lucide-react";
import type { Tone } from "../lib/format";
import { db } from "../db/db";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success";
  size?: "sm" | "md";
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({ variant = "primary", size = "md", loading, icon, className, children, disabled, ...rest }: BtnProps) {
  // Mesmos botões do Portal (classeBotao em js/ui.js)
  const base = "inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap";
  const sizes = { sm: "px-2.5 py-1 text-xs", md: "px-3.5 py-2 text-sm" };
  const variants = {
    primary: "bg-marca-600 text-white hover:bg-marca-700",
    secondary: "bg-white text-gray-700 border border-gray-200 hover:bg-gray-50 hover:border-gray-300",
    ghost: "text-gray-600 hover:bg-gray-100 hover:text-gray-900",
    danger: "bg-white border border-rose-200 text-rose-700 hover:bg-rose-50",
    success: "bg-marca-600 text-white hover:bg-marca-700",
  };
  return (
    <button className={cx(base, sizes[size], variants[variant], className)} disabled={disabled || loading} {...rest}>
      {loading ? <Loader2 className={size === "sm" ? "h-3.5 w-3.5 animate-spin" : "h-4 w-4 animate-spin"} /> : icon}
      {children}
    </button>
  );
}

export function Card({ title, actions, children, className, padded = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; padded?: boolean }) {
  return (
    <section className={cx("rounded-lg border border-gray-200 bg-white", className)}>
      {(title || actions) && (
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-5 py-2">
          <h2 className="text-[15px] font-semibold text-gray-900">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={padded ? "p-5" : ""}>{children}</div>
    </section>
  );
}

// Mesmos tons das etiquetas do Portal (etiqueta() em js/ui.js)
const toneCls: Record<Tone, string> = {
  slate: "bg-gray-100 text-gray-700",
  blue: "bg-marca-50 text-marca-700",
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-amber-50 text-amber-800",
  red: "bg-rose-50 text-rose-700",
  violet: "bg-sky-50 text-sky-800",
};

export function Badge({ tone = "slate", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs", toneCls[tone], className)}>{children}</span>;
}

export function Field({ label, hint, error, children, className }: { label: string; hint?: ReactNode; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1 block text-sm font-medium text-gray-700">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-gray-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-rose-600">{error}</span>}
    </label>
  );
}

export const inputCls = "rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 transition-colors placeholder:text-gray-400 focus:border-marca-600 focus:outline-none focus:ring-[3px] focus:ring-marca-600/12 disabled:bg-gray-50";

const width = (c?: string) => (c && /(^|\s)w-/.test(c) ? "" : "w-full");
export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(inputCls, width(props.className), props.className)} />;
}
export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cx(inputCls, width(props.className), "pr-8", props.className)} />;
}
export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(inputCls, width(props.className), props.className)} />;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-10 text-sm text-gray-600">
      <div className="spinner" /> {label ?? "Carregando..."}
    </div>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
      {icon && <div className="text-gray-300">{icon}</div>}
      <p className="text-sm font-medium text-gray-700">{title}</p>
      {children && <div className="max-w-md text-sm text-gray-500">{children}</div>}
    </div>
  );
}

export function Alert({ tone = "blue", title, children }: { tone?: "blue" | "amber" | "red" | "green"; title?: string; children?: ReactNode }) {
  // Mesmos avisos do Portal (aviso() em js/ui.js): informativo em cinza, cor só para ok, atenção e erro
  const icons = { blue: Info, amber: AlertTriangle, red: XCircle, green: CheckCircle2 };
  const cls = { blue: "bg-gray-50 border-gray-200 text-gray-700", amber: "bg-amber-50 border-amber-200 text-amber-900", red: "bg-rose-50 border-rose-200 text-rose-800", green: "bg-emerald-50 border-emerald-200 text-emerald-800" };
  const iconCls = { blue: "text-gray-400", amber: "text-amber-600", red: "text-rose-600", green: "text-emerald-600" };
  const Icon = icons[tone];
  return (
    <div className={cx("flex items-start gap-2 rounded-md border px-3 py-2 text-sm", cls[tone])}>
      <Icon className={cx("mt-0.5 h-4 w-4 shrink-0", iconCls[tone])} />
      <div>
        {title && <p className="font-medium">{title}</p>}
        {children && <div className={title ? "mt-0.5" : ""}>{children}</div>}
      </div>
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const fn = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-gray-900/30 p-4 md:items-center" onMouseDown={onClose}>
      <div className={cx("flex max-h-[92vh] w-full flex-col rounded-lg border border-gray-200 bg-white shadow-[0_8px_30px_rgb(17_24_39/0.08)]", wide ? "max-w-5xl" : "max-w-lg")} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-gray-200 px-5">
          <h3 className="text-[15px] font-semibold text-gray-900">{title}</h3>
          <button onClick={onClose} className="-mr-1 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-900" aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-5">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Stat({ label, value, tone, icon, hint }: { label: string; value: ReactNode; tone?: Tone; icon?: ReactNode; hint?: string }) {
  const color = tone ? { slate: "text-gray-900", blue: "text-marca-700", green: "text-emerald-700", amber: "text-amber-700", red: "text-rose-700", violet: "text-sky-800" }[tone] : "text-gray-900";
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>{label}</span>
        {icon && <span className="text-gray-400">{icon}</span>}
      </div>
      <div className={cx("mt-2 text-2xl font-semibold tabular-nums", color)}>{value}</div>
      {hint && <div className="mt-1 text-xs text-gray-500">{hint}</div>}
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("overflow-x-auto", className)}>
      <table className="min-w-full divide-y divide-gray-200 text-sm">{children}</table>
    </div>
  );
}
export const th = "px-3 py-2 text-left text-xs font-medium text-gray-500 bg-gray-50";
export const td = "px-3 py-2 text-gray-700";

export function Progress({ value, tone = "blue" }: { value: number; tone?: "blue" | "green" | "amber" }) {
  const c = { blue: "bg-marca-600", green: "bg-marca-500", amber: "bg-amber-500" }[tone];
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
      <div className={cx("h-full rounded-full transition-all", c)} style={{ width: `${Math.max(0, Math.min(100, value * 100))}%` }} />
    </div>
  );
}

// notificações

type Toast = { id: number; tone: "green" | "red" | "blue" | "amber"; text: string };
const ToastCtx = createContext<(tone: Toast["tone"], text: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const idRef = useRef(0);
  const push = useCallback((tone: Toast["tone"], text: string) => {
    const id = ++idRef.current;
    setItems((x) => [...x, { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === "red" ? 8000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {/* Avisos como os do Portal: fundo grafite e um ponto colorido indicando o tipo */}
      <div className="fixed bottom-4 right-4 z-[70] flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role="status" className="flex max-w-sm items-start gap-2.5 rounded-md bg-gray-900 px-3.5 py-2.5 text-sm text-gray-100">
            <span className={cx("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", { green: "bg-emerald-400", red: "bg-rose-400", blue: "bg-gray-400", amber: "bg-amber-400" }[t.tone])} />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastCtx);
  return {
    ok: (t: string) => push("green", t),
    err: (e: unknown) => push("red", e instanceof Error ? e.message : String(e)),
    info: (t: string) => push("blue", t),
    warn: (t: string) => push("amber", t),
  };
}

// imagem guardada no banco local

export function BlobImage({ id, alt, className }: { id: string; alt: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let alive = true;
    let current: string | null = null;
    setUrl(null);
    setMissing(false);
    db.blobs.get(id).then((b) => {
      if (!alive) return;
      if (!b) return setMissing(true);
      current = URL.createObjectURL(b.blob);
      setUrl(current);
    });
    return () => {
      alive = false;
      if (current) URL.revokeObjectURL(current);
    };
  }, [id]);
  if (missing) return <div className={cx("flex items-center justify-center bg-gray-100 p-6 text-xs text-gray-500", className)}>Foto não disponível (apagada para liberar espaço).</div>;
  if (!url) return <div className={cx("flex items-center justify-center bg-gray-50 p-6", className)}><Loader2 className="h-5 w-5 animate-spin text-gray-400" /></div>;
  return <img src={url} alt={alt} className={className} />;
}

/** Baixa um Blob como arquivo. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => {
    setLoading(true);
    return fn()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    reload();
  }, [reload]);
  return { data, error, loading, reload, setData };
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-lg font-semibold text-gray-900">{title}</h1>
        {subtitle && <p className="text-sm text-gray-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
