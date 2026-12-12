// Fila de correção: guarda as fotos no banco local e processa uma por vez no Web Worker.
// A fila fica no próprio banco (status "queued"): se a aba for fechada, a correção continua
// quando o app for aberto de novo.
import { db, getSettings, newId, now, type Scan } from "../db/db";
import type { WorkerRequest, WorkerResponse } from "../omr/worker";
import { ACTIVE } from "../domain/results";
import { MASK_PREFIX } from "../domain/qr";

const IMAGE_TYPES = /^image\/(jpeg|png|webp|bmp|gif|heic|heif|tiff)$/i;

async function sha256(blob: Blob): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Converte cada página de um PDF escaneado em imagem JPEG. */
async function pdfToImages(file: File): Promise<{ name: string; blob: Blob }[]> {
  const pdfjs = await import("pdfjs-dist");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  if (doc.numPages > 200) throw new Error("PDF com mais de 200 páginas.");
  const out: { name: string; blob: Blob }[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 200 / 72 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    await page.render({ canvas, viewport: vp }).promise;
    const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), "image/jpeg", 0.9));
    out.push({ name: `${file.name} (pág. ${i})`, blob });
  }
  return out;
}

export async function enqueueFiles(evaluationId: string, files: File[], onProgress?: (done: number, total: number) => void) {
  let duplicates = 0, rejected = 0;
  const ids: string[] = [];
  let done = 0;
  for (const f of files) {
    const items: { name: string; blob: Blob }[] = [];
    try {
      if (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")) items.push(...(await pdfToImages(f)));
      else if (IMAGE_TYPES.test(f.type) || /\.(jpe?g|png|webp|bmp|heic|tiff?)$/i.test(f.name)) items.push({ name: f.name, blob: f });
      else rejected++;
    } catch {
      rejected++;
    }
    for (const it of items) {
      if (it.blob.size > 30 * 1024 * 1024) { rejected++; continue; }
      const hash = await sha256(it.blob);
      const dup = await db.scans.where("sha256").equals(hash).and((s) => s.evaluationId === evaluationId && !["discarded", "superseded", "error"].includes(s.status)).first();
      const scan: Scan = {
        id: newId(), evaluationId, fileName: it.name, sha256: hash, createdAt: now(), attempts: 0,
        status: dup ? "duplicate" : "queued",
        ...(dup ? { duplicateOfId: dup.id, duplicateReason: "same_file" as const, errorMessage: "Esta foto já foi enviada antes." } : {}),
      };
      if (dup) duplicates++;
      ids.push(scan.id);
      await db.transaction("rw", db.scans, db.blobs, async () => {
        await db.scans.add(scan);
        await db.blobs.put({ id: `${scan.id}:input`, blob: it.blob });
      });
    }
    onProgress?.(++done, files.length);
  }
  startProcessing();
  return { duplicates, rejected, ids };
}

let worker: Worker | null = null;
let running = false;
const pending = new Map<string, (r: WorkerResponse) => void>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("../omr/worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      pending.get(e.data.id)?.(e.data);
      pending.delete(e.data.id);
    };
  }
  return worker;
}

function runInWorker(req: WorkerRequest): Promise<WorkerResponse> {
  return new Promise((resolve) => {
    pending.set(req.id, resolve);
    getWorker().postMessage(req);
  });
}

export async function startProcessing() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const next = await db.scans.where("status").equals("queued").sortBy("createdAt").then((l) => l[0]);
      if (!next) break;
      await processOne(next);
    }
  } finally {
    running = false;
  }
}

async function processOne(scan: Scan) {
  await db.scans.update(scan.id, { status: "processing", attempts: scan.attempts + 1 });
  const ev = await db.evaluations.get(scan.evaluationId);
  const input = (await db.blobs.get(`${scan.id}:input`)) ?? (await db.blobs.get(`${scan.id}:original`));
  if (!ev || !input) {
    await db.scans.update(scan.id, { status: "error", errorMessage: "Foto ou avaliação não encontrada." });
    return;
  }
  const settings = await getSettings();
  const res = await runInWorker({ id: scan.id, blob: input.blob, numQuestions: ev.numQuestions, numAlternatives: ev.numAlternatives, params: settings.omr });
  const patch: Partial<Scan> = { processedAt: now(), ms: res.ms };
  if (res.original) await db.blobs.put({ id: `${scan.id}:original`, blob: res.original });
  if (!res.ok) {
    Object.assign(patch, { status: "error", errorMessage: res.message });
  } else {
    await db.blobs.put({ id: `${scan.id}:overlay`, blob: res.overlay });
    Object.assign(patch, { answers: res.answers, quality: res.quality, warnings: res.warnings, errorMessage: undefined });
    if (!res.token) {
      Object.assign(patch, res.qrText?.startsWith(MASK_PREFIX)
        ? { status: "error", errorMessage: "Esta é a máscara do gabarito, não um cartão de estudante. Leia a máscara na etapa Gabarito." }
        : res.qrText
          ? { status: "error", errorMessage: "O QR Code lido não é de um cartão deste aplicativo." }
          : { status: "unidentified", errorMessage: "QR Code não lido. Identifique o estudante pelo nome impresso no cartão." });
    } else {
      const sheet = await db.sheets.where("token").equals(res.token).first();
      if (!sheet) {
        Object.assign(patch, { status: "unidentified", errorMessage: "Cartão não reconhecido neste aparelho (uma nova via, ou de uma turma cuja folha ainda não foi lida). Escolha o estudante pelo nome impresso no cartão." });
      } else if (sheet.evaluationId !== scan.evaluationId) {
        const other = await db.evaluations.get(sheet.evaluationId);
        Object.assign(patch, { status: "error", errorMessage: `Este cartão é de outra avaliação${other ? ` ("${other.title}")` : ""}.` });
      } else if (sheet.revokedAt) {
        Object.assign(patch, { status: "error", errorMessage: "Este cartão foi cancelado (foi emitida uma nova via)." });
      } else {
        Object.assign(patch, { sheetId: sheet.id, identifiedBy: "qr" });
        const other = await activeScanFor(sheet.id, scan.id);
        if (other) {
          Object.assign(patch, { status: "duplicate", duplicateOfId: other.id, duplicateReason: "same_sheet", errorMessage: `${sheet.studentName} já tem um cartão corrigido. Escolha qual foto vale.` });
        } else {
          patch.status = res.answers.some((a) => a.final === null) ? "needs_review" : "read";
        }
      }
    }
  }
  await db.transaction("rw", db.scans, db.blobs, async () => {
    await db.scans.update(scan.id, patch);
    await db.blobs.delete(`${scan.id}:input`);
  });
}

/** Lê uma única imagem (por exemplo, a máscara do gabarito) sem colocá-la na fila de correção. */
export async function readImageOnce(blob: Blob, ev: { numQuestions: number; numAlternatives: number }): Promise<WorkerResponse> {
  const settings = await getSettings();
  return runInWorker({ id: newId(), blob, numQuestions: ev.numQuestions, numAlternatives: ev.numAlternatives, params: settings.omr });
}

export async function activeScanFor(sheetId: string, excludeId?: string) {
  return db.scans.where("sheetId").equals(sheetId).and((s) => s.id !== excludeId && ACTIVE.includes(s.status)).first();
}
