// Backup completo (arquivo .zip) e restauração. Os dados só existem neste navegador:
// o backup é a forma de guardar uma cópia ou levar tudo para outro computador.
import type JSZip from "jszip";
import { db, now } from "../db/db";

const TABLES = ["settings", "classrooms", "students", "evaluations", "sheets", "scans", "overrides"] as const;

export async function exportBackup(includePhotos: boolean): Promise<Blob> {
  const JSZipC = (await import("jszip")).default;
  const zip = new JSZipC();
  const data: Record<string, unknown[]> = {};
  for (const t of TABLES) data[t] = await db.table(t).toArray();
  zip.file("dados.json", JSON.stringify({ app: "gabaritos", formato: 1, exportadoEm: now(), data }));
  if (includePhotos) {
    const folder = zip.folder("fotos")!;
    // inclui também fotos ainda não processadas (":input"), para não perder envios pendentes
    await db.blobs.each((b) => {
      folder.file(b.id.replace(":", "__") + ".jpg", b.blob);
    });
  }
  const out = await zip.generateAsync({ type: "blob", compression: "STORE" });
  await db.settings.update("app", { lastBackupAt: now() });
  return out;
}

export async function importBackup(file: File): Promise<{ evaluations: number; students: number; photos: number }> {
  let zip: JSZip;
  try {
    zip = await (await import("jszip")).default.loadAsync(file);
  } catch {
    throw new Error("Arquivo inválido. Escolha um backup .zip gerado por este aplicativo.");
  }
  const json = zip.file("dados.json");
  if (!json) throw new Error("Arquivo inválido: dados.json não encontrado.");
  const parsed = JSON.parse(await json.async("string"));
  if (parsed.app !== "gabaritos" || !parsed.data) throw new Error("Este arquivo não é um backup deste aplicativo.");
  const photos: { id: string; blob: Blob }[] = [];
  const entries = Object.values(zip.files).filter((f) => f.name.startsWith("fotos/") && !f.dir);
  for (const f of entries) {
    const id = f.name.slice("fotos/".length).replace(/\.jpg$/, "").replace("__", ":");
    photos.push({ id, blob: new Blob([await f.async("arraybuffer")], { type: "image/jpeg" }) });
  }
  await db.transaction("rw", [...TABLES.map((t) => db.table(t)), db.blobs], async () => {
    for (const t of TABLES) {
      await db.table(t).clear();
      await db.table(t).bulkAdd(parsed.data[t] ?? []);
    }
    await db.blobs.clear();
    await db.blobs.bulkAdd(photos);
  });
  return { evaluations: parsed.data.evaluations?.length ?? 0, students: parsed.data.students?.length ?? 0, photos: photos.length };
}

export async function storageEstimate(): Promise<{ usedMb: number; quotaMb: number; persisted: boolean } | null> {
  try {
    const e = await navigator.storage.estimate();
    return { usedMb: (e.usage ?? 0) / 1e6, quotaMb: (e.quota ?? 0) / 1e6, persisted: await navigator.storage.persisted() };
  } catch {
    return null;
  }
}
