// Leitura da folha da turma no aparelho do professor (câmera, PDF ou foto) e gravação no banco local.
import { db, now } from "../db/db";
import { CoverCollector, decodeCover, planImport, type CoverData } from "../domain/cover";
import type { CoverCode, CoverRequest, CoverResponse } from "../omr/coverWorker";

let worker: Worker | null = null;
let seq = 0;
const waiting = new Map<number, (codes: CoverCode[]) => void>();

function getWorker() {
  if (!worker) {
    worker = new Worker(new URL("../omr/coverWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<CoverResponse>) => {
      waiting.get(e.data.id)?.(e.data.codes);
      waiting.delete(e.data.id);
    };
  }
  return worker;
}

/** Acha todos os QR Codes de uma imagem (em segundo plano). */
export function findCodes(img: ImageData, thorough: boolean): Promise<CoverCode[]> {
  const id = ++seq;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    const req: CoverRequest = { id, width: img.width, height: img.height, data: img.data, thorough };
    getWorker().postMessage(req, [img.data.buffer]);
  });
}

export function imageDataFrom(src: CanvasImageSource, w: number, h: number, maxSide: number): ImageData {
  const s = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * s);
  canvas.height = Math.round(h * s);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export const NOT_COVER = "Não foi encontrada nenhuma folha da turma. Use a primeira folha de cada turma no PDF dos cartões (a que tem vários QR Codes).";

/** Lê as folhas da turma de um PDF (o mesmo que a coordenação imprimiu) ou de uma foto da folha. */
export async function readCoverFile(file: File, onProgress?: (text: string) => void): Promise<CoverData[]> {
  const collector = new CoverCollector();
  let sawCard = false;
  const take = (codes: CoverCode[]) => {
    for (const c of codes) {
      if (/^GB[1M]:/.test(c.text)) sawCard = true;
      else collector.add(c.bytes);
    }
  };
  const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (isPdf) {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    for (let i = 1; i <= doc.numPages; i++) {
      onProgress?.(`Lendo a página ${i} de ${doc.numPages}...`);
      const page = await doc.getPage(i);
      const vp = page.getViewport({ scale: 200 / 72 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      await page.render({ canvas, viewport: vp }).promise;
      take(await findCodes(imageDataFrom(canvas, canvas.width, canvas.height, 2400), true));
    }
  } else {
    onProgress?.("Lendo a foto...");
    let bmp: ImageBitmap;
    try {
      bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      throw new Error("Não foi possível abrir este arquivo. Use o PDF dos cartões ou uma foto JPG/PNG da folha da turma.");
    }
    take(await findCodes(imageDataFrom(bmp, bmp.width, bmp.height, 3000), true));
    bmp.close();
  }
  const sets = collector.completeAll();
  if (!sets.length) {
    const p = collector.progress();
    if (p) throw new Error(`Só ${p.got} de ${p.total} códigos da folha da turma foram lidos. Tente uma foto mais nítida, de frente e com a folha inteira.`);
    if (sawCard) throw new Error(isPdf ? "Este arquivo só tem cartões. A folha da turma é a primeira página de cada turma no PDF." : "Esta foto é de um cartão ou da máscara. Fotografe a folha da turma (a que tem vários QR Codes).");
    throw new Error(NOT_COVER);
  }
  return Promise.all(sets.map(decodeCover));
}

/** Grava a turma e a avaliação da folha no aparelho do professor. */
export async function importCover(d: CoverData) {
  const at = now();
  const plan = planImport(d, {
    classrooms: await db.classrooms.toArray(),
    evaluation: await db.evaluations.get(d.e.id),
    sheets: await db.sheets.where("evaluationId").equals(d.e.id).toArray(),
    at,
  });
  await db.transaction("rw", [db.evaluations, db.classrooms, db.students, db.sheets, db.settings], async () => {
    if (plan.newClassroom) await db.classrooms.put(plan.newClassroom);
    await db.students.bulkPut(plan.students);
    if (plan.revoke.length) await db.sheets.bulkUpdate(plan.revoke.map((id) => ({ key: id, changes: { revokedAt: at } })));
    await db.sheets.bulkPut(plan.sheets);
    await db.evaluations.put(plan.evaluation);
    const s = await db.settings.get("app");
    if (s && !s.schoolName && d.sc) await db.settings.update("app", { schoolName: d.sc });
  });
  return { evaluation: plan.evaluation, isUpdate: plan.classKnown, classroom: plan.classroomName, cards: plan.sheets.length, withKey: !!plan.evaluation.key };
}
