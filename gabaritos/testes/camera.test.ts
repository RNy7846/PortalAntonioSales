// Detecção do modo câmera sobre as fotografias sintéticas, reduzidas para o tamanho usado na análise
// do vídeo (1280 px no maior lado). Se as imagens não existirem, o teste é ignorado.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import jpeg from "jpeg-js";
import { describe, expect, it } from "vitest";
import { downscaleRGBA } from "../src/omr/image";
import { liveDetect } from "../src/omr/live";

const DIR = join(__dirname, "fixtures", "img");
const MANIFEST = join(DIR, "manifest.json");

describe.runIf(existsSync(MANIFEST))("modo câmera (imagens sintéticas)", () => {
  it("reconhece o cartão e os 4 quadrados sem confundir estudantes", () => {
    const items: { file: string; condition: string; token: string }[] = JSON.parse(readFileSync(MANIFEST, "utf-8"));
    let qr = 0, ready = 0, wrong = 0;
    const misses: string[] = [];
    for (const it of items) {
      const raw = jpeg.decode(readFileSync(join(DIR, it.file)), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 2048 });
      const img = downscaleRGBA({ width: raw.width, height: raw.height, data: new Uint8ClampedArray(raw.data.buffer) }, 1280);
      const r = liveDetect(img);
      if (r.token && r.token !== it.token) wrong++;
      if (r.token === it.token) qr++;
      if (r.token === it.token && r.markers === 4) ready++;
      else misses.push(`${it.file} (${it.condition}): qr=${!!r.token} quadrados=${r.markers}`);
    }
    console.log(`modo câmera: QR ${qr}/${items.length}, pronto para foto ${ready}/${items.length}\n${misses.join("\n")}`);
    expect(wrong).toBe(0);
    expect(ready / items.length).toBeGreaterThanOrEqual(0.85);
  }, 600_000);
});
