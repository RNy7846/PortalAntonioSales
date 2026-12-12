// Modo câmera: mostra o vídeo da câmera, reconhece o cartão pelo QR Code e tira a foto sozinho
// quando a folha inteira está enquadrada e parada. Cada foto entra na fila de correção na hora.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Camera, CameraOff, ListChecks, RefreshCw, SwitchCamera, X, Zap, ZapOff } from "lucide-react";
import { db, type Evaluation, type Sheet } from "../db/db";
import { ACTIVE } from "../domain/results";
import { SCAN_STATUS } from "../lib/format";
import type { LiveRequest, LiveResponse } from "../omr/liveWorker";
import type { LiveResult } from "../omr/live";
import { enqueueFiles } from "../services/processing";
import { Badge, cx } from "./ui";

type Tone = "idle" | "warn" | "ok" | "bad" | "done";
type Status = { text: string; tone: Tone };
type Shot = { scanId: string; token: string | null; name: string | null; classroom: string | null; at: number };
type SheetLookup = { sheet: Sheet | null };

const ANALYSIS_MAX_SIDE = 1280;
const STABLE_FRAMES = 3;
const STABLE_MOVE = 0.015;
const TONE_CLASS: Record<Tone, string> = {
  idle: "bg-black/60 text-white",
  warn: "bg-amber-500 text-white",
  ok: "bg-emerald-600 text-white",
  bad: "bg-rose-600 text-white",
  done: "bg-marca-600 text-white",
};
const STROKE: Record<Tone, string> = { idle: "#ffffff", warn: "#f59e0b", ok: "#10b981", bad: "#ef4444", done: "#16897C" };

function cameraError(e: unknown): string {
  const name = (e as { name?: string })?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "O navegador não liberou a câmera. Clique no cadeado ao lado do endereço do site, permita a câmera e tente de novo.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Nenhuma câmera foi encontrada neste aparelho.";
  if (name === "NotReadableError" || name === "AbortError") return "A câmera está sendo usada por outro programa. Feche o outro programa e tente de novo.";
  return "Não foi possível abrir a câmera.";
}

function stamp(n: number) {
  const d = new Date();
  const p = (v: number) => String(v).padStart(2, "0");
  return `camera-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${n}.jpg`;
}

export default function CameraScanner({ ev, onClose }: { ev: Evaluation; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const busyRef = useRef(false);
  const capturingRef = useRef(false);
  const frameIdRef = useRef(0);
  const stableRef = useRef<{ token: string | null; center: [number, number] | null; count: number }>({ token: null, center: null, count: 0 });
  const sheetCache = useRef(new Map<string, SheetLookup>());
  const sessionTokens = useRef(new Set<string>());
  const audioRef = useRef<AudioContext | null>(null);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const autoRef = useRef(true);

  const [phase, setPhase] = useState<"starting" | "live" | "error">("starting");
  const [error, setError] = useState("");
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState<string | undefined>();
  const [torch, setTorch] = useState<{ available: boolean; on: boolean }>({ available: false, on: false });
  const [auto, setAuto] = useState(true);
  const [status, setStatus] = useState<Status>({ text: "Abrindo a câmera...", tone: "idle" });
  const [overlay, setOverlay] = useState<{ w: number; h: number; page: [number, number][] | null; tone: Tone }>({ w: 16, h: 9, page: null, tone: "idle" });
  const [shots, setShots] = useState<Shot[]>([]);
  const [flash, setFlash] = useState(false);
  const [showQueue, setShowQueue] = useState(false);

  useEffect(() => { autoRef.current = auto; }, [auto]);

  // câmera
  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const start = useCallback(async (id?: string) => {
    stopStream();
    setPhase("starting");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError("A câmera só funciona quando o site é aberto por um endereço seguro (https), como o do GitHub Pages.");
      setPhase("error");
      return;
    }
    try {
      const size = { width: { ideal: 3840 }, height: { ideal: 2160 } };
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: id ? { deviceId: { exact: id }, ...size } : { facingMode: { ideal: "environment" }, ...size },
      });
      streamRef.current = stream;
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => undefined);
      const track = stream.getVideoTracks()[0];
      track.addEventListener("ended", () => { setError("A câmera foi desconectada."); setPhase("error"); });
      const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] };
      if (caps.focusMode?.includes("continuous")) {
        track.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => undefined);
      }
      setTorch({ available: !!caps.torch, on: false });
      setDeviceId(track.getSettings().deviceId);
      const all = await navigator.mediaDevices.enumerateDevices();
      setDevices(all.filter((d) => d.kind === "videoinput"));
      setStatus({ text: "Aponte a câmera para um cartão", tone: "idle" });
      setPhase("live");
    } catch (e) {
      setError(cameraError(e));
      setPhase("error");
    }
  }, [stopStream]);

  useEffect(() => {
    start();
    try {
      audioRef.current = new AudioContext();
    } catch {
      audioRef.current = null;
    }
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
    nav.wakeLock?.request("screen").then((w) => { wakeRef.current = w; }).catch(() => undefined);
    // sem barras de rolagem da página por trás enquanto a câmera ocupa a tela
    const root = document.documentElement;
    const prevOverflow = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      stopStream();
      workerRef.current?.terminate();
      workerRef.current = null;
      audioRef.current?.close().catch(() => undefined);
      wakeRef.current?.release().catch(() => undefined);
      root.style.overflow = prevOverflow;
    };
  }, [start, stopStream]);

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === " " && phase === "live") { e.preventDefault(); capture(null); }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  });

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const on = !torch.on;
    try {
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      setTorch({ available: true, on });
    } catch {
      setTorch({ available: false, on: false });
    }
  };

  const switchCamera = () => {
    if (devices.length < 2) return;
    const i = devices.findIndex((d) => d.deviceId === deviceId);
    start(devices[(i + 1) % devices.length].deviceId);
  };

  // captura
  const feedback = () => {
    setFlash(true);
    setTimeout(() => setFlash(false), 180);
    navigator.vibrate?.(60);
    const ctx = audioRef.current;
    if (ctx) {
      ctx.resume().catch(() => undefined);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 1046;
      g.gain.setValueAtTime(0.15, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      o.connect(g).connect(ctx.destination);
      o.start();
      o.stop(ctx.currentTime + 0.13);
    }
  };

  const capture = async (found: { token: string; sheet: Sheet } | null) => {
    const video = videoRef.current;
    if (!video || capturingRef.current || !video.videoWidth) return;
    capturingRef.current = true;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d")!.drawImage(video, 0, 0);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.92));
      if (!blob) throw new Error("Falha ao gerar a foto.");
      const n = shots.length + 1;
      const r = await enqueueFiles(ev.id, [new File([blob], stamp(n), { type: "image/jpeg" })]);
      if (!r.ids.length) throw new Error("A foto não foi aceita.");
      if (found) sessionTokens.current.add(found.token);
      setShots((s) => [{ scanId: r.ids[0], token: found?.token ?? null, name: found?.sheet.studentName ?? null, classroom: found?.sheet.classroomName ?? null, at: Date.now() }, ...s]);
      feedback();
      setStatus({ text: found ? `Foto tirada: ${found.sheet.studentName}. Pode passar para o próximo cartão.` : "Foto tirada.", tone: "done" });
      stableRef.current = { token: found?.token ?? null, center: null, count: 0 };
    } catch (e) {
      setStatus({ text: e instanceof Error ? e.message : "Não foi possível tirar a foto.", tone: "bad" });
    } finally {
      setTimeout(() => { capturingRef.current = false; }, 400);
    }
  };

  // análise contínua
  const lookup = async (token: string): Promise<SheetLookup> => {
    const c = sheetCache.current.get(token);
    if (c) return c;
    const sheet = (await db.sheets.where("token").equals(token).first()) ?? null;
    const v = { sheet };
    sheetCache.current.set(token, v);
    return v;
  };

  const handle = async (msg: LiveResponse) => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const r: LiveResult = msg.result;
    const k = video.videoWidth / msg.width;
    const page = r.page ? r.page.map(([x, y]) => [x * k, y * k] as [number, number]) : null;
    const show = (s: Status, tone: Tone = s.tone) => {
      setStatus(s);
      setOverlay({ w: video.videoWidth, h: video.videoHeight, page, tone });
    };
    if (capturingRef.current) return;
    if (!r.qrText) {
      stableRef.current = { token: null, center: null, count: 0 };
      return show({ text: "Aponte a câmera para um cartão", tone: "idle" });
    }
    if (!r.token) return show({ text: r.qrText.startsWith("GBM:") ? "Esta é a máscara do gabarito. Leia a máscara na etapa Gabarito." : "Este QR Code não é de um cartão deste aplicativo.", tone: "bad" });
    const { sheet } = await lookup(r.token);
    if (!sheet) return show({ text: "Cartão não reconhecido (nova via, ou turma cuja folha ainda não foi lida). Toque no botão para fotografar e escolha o estudante depois.", tone: "warn" });
    if (sheet.evaluationId !== ev.id) return show({ text: "Este cartão é de outra avaliação.", tone: "bad" });
    if (sheet.revokedAt) return show({ text: `Cartão cancelado de ${sheet.studentName} (foi emitida uma nova via).`, tone: "bad" });
    const name = sheet.studentName;
    const already = sessionTokens.current.has(r.token)
      || !!(await db.scans.where("sheetId").equals(sheet.id).and((s) => ACTIVE.includes(s.status)).first());
    if (already) {
      stableRef.current = { token: r.token, center: null, count: 0 };
      return show({ text: `${name} já foi fotografado. Passe para o próximo cartão (ou use o botão para tirar outra foto).`, tone: "done" });
    }
    if (r.markers < 4) {
      stableRef.current = { token: r.token, center: null, count: 0 };
      return show({ text: `${name}: afaste um pouco para aparecerem os 4 quadrados pretos.`, tone: "warn" });
    }
    const st = stableRef.current;
    const diag = Math.hypot(msg.width, msg.height);
    const c = r.qrCenter!;
    const still = st.token === r.token && st.center && Math.hypot(c[0] - st.center[0], c[1] - st.center[1]) / diag < STABLE_MOVE;
    stableRef.current = { token: r.token, center: c, count: still ? st.count + 1 : 1 };
    if (!autoRef.current) return show({ text: `${name}: cartão enquadrado. Toque no botão para fotografar.`, tone: "ok" });
    if (stableRef.current.count >= STABLE_FRAMES) {
      show({ text: `${name}: fotografando...`, tone: "ok" });
      await capture({ token: r.token, sheet });
      return;
    }
    show({ text: `${name}: segure firme...`, tone: "ok" });
  };
  const handleRef = useRef(handle);
  handleRef.current = handle;

  useEffect(() => {
    if (phase !== "live") return;
    const w = new Worker(new URL("../omr/liveWorker.ts", import.meta.url), { type: "module" });
    workerRef.current = w;
    w.onmessage = async (e: MessageEvent<LiveResponse>) => {
      try {
        await handleRef.current(e.data);
      } finally {
        busyRef.current = false;
      }
    };
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const timer = setInterval(() => {
      const video = videoRef.current;
      if (busyRef.current || !video || video.readyState < 2 || !video.videoWidth) return;
      const s = Math.min(1, ANALYSIS_MAX_SIDE / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * s);
      canvas.height = Math.round(video.videoHeight * s);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      busyRef.current = true;
      const req: LiveRequest = { id: ++frameIdRef.current, width: img.width, height: img.height, data: img.data };
      w.postMessage(req, [img.data.buffer]);
    }, 180);
    return () => {
      clearInterval(timer);
      w.terminate();
      if (workerRef.current === w) workerRef.current = null;
      busyRef.current = false;
    };
  }, [phase]);

  // fila
  const queue = useLiveQuery(async () => {
    const sheets = (await db.sheets.where("evaluationId").equals(ev.id).toArray()).filter((s) => !s.revokedAt);
    const scans = await db.scans.where("evaluationId").equals(ev.id).toArray();
    const done = new Set(scans.filter((s) => s.sheetId && ACTIVE.includes(s.status)).map((s) => s.sheetId!));
    const byId = new Map(scans.map((s) => [s.id, s]));
    return { sheets, done, byId };
  }, [ev.id]);
  const missing = useMemo(() => {
    if (!queue) return [];
    return queue.sheets
      .filter((s) => !queue.done.has(s.id) && !sessionTokens.current.has(s.token))
      .sort((a, b) => a.classroomName.localeCompare(b.classroomName) || a.studentName.localeCompare(b.studentName, "pt-BR"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, shots]);

  const vw = overlay.w, vh = overlay.h;
  const guideH = vh * 0.88, guideW = (guideH * 210) / 297;

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white lg:flex-row" role="dialog" aria-modal aria-label="Fotografar cartões com a câmera">
      <div className="relative min-h-0 flex-1">
        <video ref={videoRef} className="absolute inset-0 h-full w-full object-contain" playsInline muted autoPlay />
        {phase === "live" && (
          <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${vw} ${vh}`} preserveAspectRatio="xMidYMid meet">
            {overlay.page ? (
              <polygon points={overlay.page.map((p) => p.join(",")).join(" ")} fill={STROKE[overlay.tone] + "22"} stroke={STROKE[overlay.tone]} strokeWidth={Math.max(3, vw / 250)} strokeLinejoin="round" />
            ) : (
              <rect x={(vw - guideW) / 2} y={(vh - guideH) / 2} width={guideW} height={guideH} rx={vw / 100} fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth={Math.max(2, vw / 400)} strokeDasharray={`${vw / 60} ${vw / 90}`} />
            )}
          </svg>
        )}
        {flash && <div className="absolute inset-0 bg-white/70" />}

        <div className="absolute inset-x-0 top-0 flex items-start gap-2 p-3">
          <p className={cx("flex-1 rounded-lg px-3 py-2 text-sm font-medium shadow", TONE_CLASS[status.tone])} aria-live="polite">{phase === "error" ? "Câmera indisponível" : status.text}</p>
          <button onClick={onClose} className="rounded-full bg-black/60 p-2 hover:bg-black/80" aria-label="Fechar a câmera"><X className="h-6 w-6" /></button>
        </div>

        {phase === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <CameraOff className="h-12 w-12 text-gray-400" />
            <p className="max-w-md text-sm text-gray-200">{error}</p>
            <div className="flex gap-2">
              <button onClick={() => start(deviceId)} className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-medium text-gray-900"><RefreshCw className="h-4 w-4" /> Tentar de novo</button>
              <button onClick={onClose} className="rounded-lg border border-white/40 px-4 py-2 text-sm">Fechar</button>
            </div>
          </div>
        )}

        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 to-transparent px-4 pb-5 pt-10">
          <div className="flex items-center gap-2">
            <button onClick={() => setAuto((a) => !a)} className={cx("rounded-full px-3 py-2 text-xs font-semibold", auto ? "bg-emerald-600" : "bg-white/20")} aria-pressed={auto}
              title="Com a captura automática ligada, a foto é tirada sozinha quando o cartão está enquadrado e parado">
              {auto ? "Automático" : "Manual"}
            </button>
            {torch.available && (
              <button onClick={toggleTorch} className="rounded-full bg-white/20 p-2.5" aria-label={torch.on ? "Desligar a lanterna" : "Ligar a lanterna"}>
                {torch.on ? <ZapOff className="h-5 w-5" /> : <Zap className="h-5 w-5" />}
              </button>
            )}
          </div>
          <button onClick={() => capture(null)} disabled={phase !== "live"} aria-label="Tirar foto"
            className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border-4 border-white bg-white/25 transition active:scale-95 disabled:opacity-40">
            <Camera className="h-7 w-7" />
          </button>
          <div className="flex items-center gap-2">
            {devices.length > 1 && (
              <button onClick={switchCamera} className="rounded-full bg-white/20 p-2.5" aria-label="Trocar de câmera"><SwitchCamera className="h-5 w-5" /></button>
            )}
            <button onClick={() => setShowQueue((v) => !v)} className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-2 text-xs font-semibold lg:hidden" aria-expanded={showQueue}>
              <ListChecks className="h-4 w-4" /> {shots.length} / {missing.length}
            </button>
          </div>
        </div>
      </div>

      <aside className={cx("max-h-[45vh] flex-col bg-white text-gray-800 lg:flex lg:max-h-none lg:w-80", showQueue ? "flex" : "hidden")}>
        <QueuePanel shots={shots} missing={missing} byId={queue?.byId} />
      </aside>
    </div>,
    document.body,
  );
}

function QueuePanel({ shots, missing, byId }: { shots: Shot[]; missing: Sheet[]; byId?: Map<string, { status: string }> }) {
  const [tab, setTab] = useState<"shots" | "missing">("shots");
  return (
    <>
      <div className="flex border-b border-gray-200 text-sm">
        <button onClick={() => setTab("shots")} className={cx("flex-1 px-3 py-2.5 font-medium", tab === "shots" ? "border-b-2 border-marca-700 text-marca-700" : "text-gray-500")}>Fotografados ({shots.length})</button>
        <button onClick={() => setTab("missing")} className={cx("flex-1 px-3 py-2.5 font-medium", tab === "missing" ? "border-b-2 border-marca-700 text-marca-700" : "text-gray-500")}>Faltam ({missing.length})</button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab === "shots" ? (
          !shots.length ? <p className="p-4 text-sm text-gray-500">As fotos tiradas aparecem aqui. A correção começa na hora, em segundo plano.</p> : (
            <ul className="divide-y divide-gray-100">
              {shots.map((s) => {
                const st = byId?.get(s.scanId)?.status ?? "queued";
                return (
                  <li key={s.scanId} className="flex items-center justify-between gap-2 px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{s.name ?? "Foto manual"}</p>
                      <p className="text-xs text-gray-500">{s.classroom ?? new Date(s.at).toLocaleTimeString("pt-BR")}</p>
                    </div>
                    <Badge tone={SCAN_STATUS[st]?.tone}>{SCAN_STATUS[st]?.label}</Badge>
                  </li>
                );
              })}
            </ul>
          )
        ) : !missing.length ? <p className="p-4 text-sm text-gray-500">Todos os cartões desta avaliação já foram fotografados.</p> : (
          <ul className="divide-y divide-gray-100">
            {missing.map((s) => (
              <li key={s.id} className="px-3 py-2">
                <p className="truncate text-sm">{s.studentName}</p>
                <p className="text-xs text-gray-500">{s.classroomName}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
