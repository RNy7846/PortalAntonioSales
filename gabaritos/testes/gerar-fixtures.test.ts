// Gera PDFs de cartões (com o mesmo código usado no navegador) + geometria em JSON, para o gerador
// Python de fotografias sintéticas (testes/py/sintetico.py). Só roda com GERAR_FIXTURES=1.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { computeLayout } from "../src/omr/layout";
import { newShortCode, newToken } from "../src/domain/qr";
import { renderSheetsPdf } from "../src/domain/sheetPdf";

const OUT = join(__dirname, "fixtures", "pdf");
const CONFIGS: [number, number, number][] = [
  // [questões, alternativas, quantidade de cartões]
  [10, 5, 12],
  [40, 5, 24],
  [90, 4, 2],
];

describe.runIf(process.env.GERAR_FIXTURES === "1")("gerar fixtures", () => {
  it("gera PDFs e geometria", () => {
    mkdirSync(OUT, { recursive: true });
    for (const [nq, na, count] of CONFIGS) {
      const sheets = Array.from({ length: count }, (_, i) => ({
        school: "Escola de Teste (DADOS FICTÍCIOS)",
        evaluationTitle: "Avaliação Sintética",
        subject: "Matemática",
        appliedOn: "2026-12-08",
        studentName: `Estudante Fictício ${String(i + 1).padStart(2, "0")} com Nome Comprido para Teste`,
        registration: String(1000 + i),
        classroomName: "1º A",
        token: newToken(),
        shortCode: newShortCode(),
        numQuestions: nq,
        numAlternatives: na,
      }));
      const doc = renderSheetsPdf(sheets);
      const name = `q${nq}_a${na}`;
      writeFileSync(join(OUT, `${name}.pdf`), Buffer.from(doc.output("arraybuffer")));
      writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ layout: computeLayout(nq, na), tokens: sheets.map((s) => s.token) }));
    }
  });
});
