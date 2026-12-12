// Benchmark da leitura OMR sobre fotografias SINTÉTICAS (geradas por testes/py/sintetico.py).
// Se as imagens não existirem, o teste é ignorado. Resultado gravado em docs/BENCHMARK_OMR.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import jpeg from "jpeg-js";
import { describe, expect, it } from "vitest";
import { DEFAULT_OMR } from "../src/db/db";
import { computeLayout } from "../src/omr/layout";
import { ReadError, prepare, read } from "../src/omr/pipeline";

const DIR = join(__dirname, "fixtures", "img");
const MANIFEST = join(DIR, "manifest.json");

type Item = {
  file: string; condition: string; token: string; numQuestions: number; numAlternatives: number;
  marks: Record<string, { kind: string; letters: string; expected: string; ambiguous: boolean }>;
};

describe.runIf(existsSync(MANIFEST))("benchmark OMR (imagens sintéticas)", () => {
  it("não aceita resposta errada e envia casos ambíguos para revisão", () => {
    const items: Item[] = JSON.parse(readFileSync(MANIFEST, "utf-8"));
    const by: Record<string, any> = {};
    const errors: string[] = [];
    for (const it of items) {
      const m = (by[it.condition] ??= { images: 0, qr: 0, alignFail: 0, questions: 0, accepted: 0, acceptedOk: 0, clean: 0, cleanReviewed: 0, amb: 0, ambCaught: 0, fp: 0, fn: 0, ms: [] as number[] });
      m.images++;
      const raw = jpeg.decode(readFileSync(join(DIR, it.file)), { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 2048 });
      const img = { width: raw.width, height: raw.height, data: new Uint8ClampedArray(raw.data.buffer) };
      const t0 = performance.now();
      let out;
      let prep;
      try {
        prep = prepare(img);
        out = read(prep, computeLayout(it.numQuestions, it.numAlternatives), DEFAULT_OMR);
      } catch (e) {
        if (e instanceof ReadError) {
          m.alignFail++;
          m.ms.push(performance.now() - t0);
          continue;
        }
        throw e;
      }
      m.ms.push(performance.now() - t0);
      if (prep.token === it.token) m.qr++;
      else if (prep.token) errors.push(`${it.file}: QR lido com token diferente`);
      for (const a of out.answers) {
        const spec = it.marks[String(a.q)];
        const truth = new Set(spec.kind === "erasure" ? [spec.letters[0]] : spec.expected.split(",").filter(Boolean));
        const got = new Set(a.detected.split(",").filter(Boolean));
        m.questions++;
        if (spec.ambiguous) { m.amb++; if (a.needsReview) m.ambCaught++; }
        else { m.clean++; if (a.needsReview) m.cleanReviewed++; }
        if (a.needsReview) continue;
        m.accepted++;
        const extra = [...got].some((x) => !truth.has(x));
        const missing = [...truth].some((x) => !got.has(x));
        if (extra) m.fp++;
        if (missing) m.fn++;
        if (!spec.ambiguous && !extra && !missing) m.acceptedOk++;
        if (extra || missing) errors.push(`${it.file} Q${a.q}: leu "${a.detected}", esperado "${spec.expected}" (${spec.kind}) scores=${a.scores.join("/")}`);
      }
    }
    const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1).replace(".", ",")}%` : "-");
    const rows = Object.entries(by).map(([k, m]: [string, any]) => {
      const cleanAcc = m.accepted - (m.amb - m.ambCaught);
      return `| ${k} | ${m.images} | ${pct(m.qr, m.images)} | ${m.alignFail} | ${pct(m.acceptedOk, cleanAcc)} | ${pct(m.cleanReviewed, m.clean)} | ${pct(m.ambCaught, m.amb)} | ${pct(m.fp, m.accepted)} | ${pct(m.fn, m.accepted)} | ${Math.round(m.ms.reduce((s: number, x: number) => s + x, 0) / m.ms.length)} ms |`;
    });
    const tot = Object.values(by).reduce((s: any, m: any) => { for (const k of Object.keys(m)) s[k] = k === "ms" ? [...(s.ms || []), ...m.ms] : (s[k] || 0) + m[k]; return s; }, {} as any);
    const md = [
      "# Benchmark da leitura (imagens sintéticas)",
      "",
      "Gerado por `npm test` a partir de `testes/py/sintetico.py`: os PDFs reais do app são renderizados,",
      "recebem marcações simuladas (caneta azul/preta, lápis, dupla, fraca, incompleta, rasura, X) e",
      "degradações de captura. Não substitui o teste com fotos reais de celular.",
      "",
      "| Condição | Imagens | QR identificado | Falha de alinhamento | Acurácia das aceitas | Revisão em marcas nítidas | Ambíguas enviadas à revisão | Falsos positivos | Falsos negativos | Tempo médio |",
      "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
      ...rows,
      `| **Total** | ${tot.images} | ${pct(tot.qr, tot.images)} | ${tot.alignFail} | ${pct(tot.acceptedOk, tot.accepted - (tot.amb - tot.ambCaught))} | ${pct(tot.cleanReviewed, tot.clean)} | ${pct(tot.ambCaught, tot.amb)} | ${pct(tot.fp, tot.accepted)} | ${pct(tot.fn, tot.accepted)} | ${Math.round(tot.ms.reduce((s: number, x: number) => s + x, 0) / tot.ms.length)} ms |`,
      "",
      "Tempo medido no Node (uma thread); no navegador a leitura roda em segundo plano (Web Worker).",
    ].join("\n");
    mkdirSync(join(__dirname, "..", "docs"), { recursive: true });
    writeFileSync(join(__dirname, "..", "docs", "BENCHMARK_OMR.md"), md + "\n");
    console.log(md);
    if (errors.length) console.log(errors.slice(0, 30).join("\n"));
    expect(errors).toEqual([]);
    expect(tot.ambCaught).toBe(tot.amb);
  }, 600_000);
});
