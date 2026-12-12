// Câmera para ler a folha da turma: junta os QR Codes lidos em vários quadros até completar a folha.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CameraOff, RefreshCw, X } from "lucide-react";
import { CoverCollector, decodeCover, type CoverData } from "../domain/cover";
import { findCodes, imageDataFrom } from "../services/cover";
import { cx } from "./ui";

export default function CoverScanner({ onRead, onClose }: { onRead: (d: CoverData) => Promise<void>; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const collector = useRef(new CoverCollector());
  const doneRef = useRef(false);
  const onReadRef = useRef(onRead);
  onReadRef.current = onRead;
  const [phase, setPhase] = useState<"starting" | "live" | "error" | "saving">("starting");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<{ got: number[]; total: number } | null>(null);
  const [hint, setHint] = useState("Aponte a câmera para a folha da turma");

  const start = async () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    setPhase("starting");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError("A câmera só funciona quando o site é aberto por um endereço seguro (https), como o do GitHub Pages.");
      setPhase("error");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } },
      });
      streamRef.current = stream;
      videoRef.current!.srcObject = stream;
      await videoRef.current!.play().catch(() => undefined);
      setPhase("live");
    } catch (e) {
      const name = (e as { name?: string })?.name;
      setError(name === "NotAllowedError" ? "O navegador não liberou a câmera. Permita a câmera para este site e tente de novo." : "Não foi possível abrir a câmera.");
      setPhase("error");
    }
  };

  useEffect(() => {
    start();
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      root.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== "live") return;
    let stop = false, n = 0;
    const loop = async () => {
      while (!stop && !doneRef.current) {
        const v = videoRef.current;
        if (v && v.readyState >= 2 && v.videoWidth) {
          const codes = await findCodes(imageDataFrom(v, v.videoWidth, v.videoHeight, 2000), n++ % 2 === 1);
          let card = false;
          for (const c of codes) {
            if (/^GB[1M]:/.test(c.text)) card = true;
            else collector.current.add(c.bytes);
          }
          const p = collector.current.progress();
          if (p) setProgress({ got: collector.current.readIndexes(), total: p.total });
          const full = collector.current.complete();
          if (full) {
            doneRef.current = true;
            setPhase("saving");
            setHint("Folha lida. Guardando...");
            try {
              await onReadRef.current(await decodeCover(full));
            } catch (e) {
              setError(e instanceof Error ? e.message : "Não foi possível usar esta folha.");
              setPhase("error");
            }
            return;
          }
          setHint(card ? "Isto é um cartão ou a máscara. Aponte para a folha da turma (a que tem vários QR Codes)."
            : p ? `Aproxime a câmera dos códigos que faltam (${p.total - p.got} de ${p.total}).`
              : "Aponte a câmera para a folha da turma, com todos os QR Codes aparecendo.");
        }
        await new Promise((r) => setTimeout(r, 250));
      }
    };
    loop();
    return () => { stop = true; };
  }, [phase]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white" role="dialog" aria-modal aria-label="Ler a folha da turma">
      <div className="relative min-h-0 flex-1">
        <video ref={videoRef} className="absolute inset-0 h-full w-full object-contain" playsInline muted autoPlay />
        <div className="absolute inset-x-0 top-0 flex items-start gap-2 p-3">
          <p className="flex-1 rounded-lg bg-black/60 px-3 py-2 text-sm font-medium" aria-live="polite">{phase === "error" ? "Não foi possível ler a folha" : hint}</p>
          <button onClick={onClose} className="rounded-full bg-black/60 p-2 hover:bg-black/80" aria-label="Fechar a câmera"><X className="h-6 w-6" /></button>
        </div>
        {progress && phase !== "error" && (
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap justify-center gap-1.5 bg-gradient-to-t from-black/80 to-transparent px-4 pb-6 pt-10">
            {Array.from({ length: progress.total }, (_, i) => i + 1).map((i) => (
              <span key={i} className={cx("flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold", progress.got.includes(i) ? "bg-emerald-500" : "bg-white/20")}>{i}</span>
            ))}
            <p className="w-full pt-1 text-center text-xs text-gray-300">Códigos lidos. Os números são os mesmos impressos abaixo de cada QR Code.</p>
          </div>
        )}
        {phase === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
            <CameraOff className="h-12 w-12 text-gray-400" />
            <p className="max-w-md text-sm text-gray-200">{error}</p>
            <div className="flex gap-2">
              <button onClick={() => { doneRef.current = false; collector.current = new CoverCollector(); setProgress(null); start(); }}
                className="inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-medium text-gray-900"><RefreshCw className="h-4 w-4" /> Tentar de novo</button>
              <button onClick={onClose} className="rounded-lg border border-white/40 px-4 py-2 text-sm">Fechar</button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
