// PDF com as notas consolidadas, para compartilhar (WhatsApp, e-mail) sem precisar da planilha.
// Uma tabela por turma: estudante, nota de cada disciplina do caderno, nota geral e situação.
import { jsPDF } from "jspdf";
import type { Evaluation } from "../db/db";
import { sectionRanges } from "./cadernos";
import { stats, type ResultRow } from "./results";

const fmt = (v: number | null | undefined, d: number) =>
  v === null || v === undefined ? "-" : v.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });

const SITUATION: Record<ResultRow["situation"], string> = {
  ok: "",
  pending: "Revisão pendente",
  no_scan: "Sem cartão",
  no_key: "Sem gabarito",
};

type Col = { title: string; w: number; align: "left" | "right" | "center"; get: (r: ResultRow, i: number) => string; bold?: boolean };

export function renderGradesPdf(ev: Evaluation, byClass: { name: string; rows: ResultRow[] }[], school: string, now = new Date(), compress = true): jsPDF {
  const secs = sectionRanges(ev.sections);
  const landscape = secs.length > 3;
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: landscape ? "landscape" : "portrait", compress });
  doc.setProperties({ title: `Notas - ${ev.title}`, creator: "Gabaritos" });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = 12, d = ev.decimals;

  const fixed: Col[] = [
    { title: "Nº", w: 8, align: "right", get: (_r, i) => String(i + 1) },
    { title: "Estudante", w: 0, align: "left", get: (r) => r.student.fullName },
  ];
  const secCols: Col[] = secs.map((s, k) => ({
    title: `${s.name}\n(${s.from} a ${s.to})`, w: 22, align: "center",
    get: (r) => (r.grade && r.situation !== "no_key" ? fmt(r.grade.sections[k]?.score, d) : "-"),
  }));
  const tail: Col[] = [
    { title: secs.length ? "Nota\ngeral" : "Nota", w: 16, align: "center", bold: true, get: (r) => fmt(r.grade?.final, d) },
    { title: "Acertos", w: 15, align: "center", get: (r) => (r.grade && r.situation !== "no_key" ? `${r.grade.correct}/${ev.numQuestions}` : "-") },
    { title: "Observação", w: 30, align: "left", get: (r) => (r.grade?.override ? "Nota alterada" : SITUATION[r.situation]) },
  ];
  const cols = [...fixed, ...secCols, ...tail];
  cols[1].w = W - 2 * M - cols.reduce((a, c) => a + c.w, 0);

  const fit = (t: string, w: number) => {
    let s = t;
    while (s.length > 3 && doc.getTextWidth(s) > w - 2) s = s.slice(0, -2) + ".";
    return s;
  };

  const header = (cls: string, cont: boolean) => {
    doc.setTextColor(0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(fit(ev.title, W - 2 * M), M, 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(80);
    const info = [school, ev.area || ev.subject, ev.appliedOn ? ev.appliedOn.split("-").reverse().join("/") : ""].filter(Boolean).join(" · ");
    doc.text(fit(info, W - 2 * M), M, 19.5);
    doc.setTextColor(0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(`Turma ${cls}${cont ? " (continuação)" : ""}`, M, 27);
    return 31;
  };

  // cabeçalho com quebra de linha (o nome da disciplina não é cortado)
  const headLines = (c: Col) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    return c.title.split("\n").flatMap((part) => doc.splitTextToSize(part, c.w - 2) as string[]);
  };
  const tableHead = (y: number) => {
    const all = cols.map(headLines);
    const h = Math.max(...all.map((l) => l.length)) * 3.2 + 2.6;
    doc.setFillColor(31, 78, 121);
    doc.rect(M, y, W - 2 * M, h, "F");
    doc.setTextColor(255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    let x = M;
    cols.forEach((c, k) => {
      const lines = all[k];
      const top = y + (h - lines.length * 3.2) / 2 + 2.4;
      const tx = c.align === "left" ? x + 1.5 : c.align === "right" ? x + c.w - 1.5 : x + c.w / 2;
      lines.forEach((l, i) => doc.text(l, tx, top + i * 3.2, { align: c.align }));
      x += c.w;
    });
    doc.setTextColor(0);
    return y + h;
  };

  const ROW = 6;
  byClass.forEach((cls, ci) => {
    if (ci > 0) doc.addPage();
    let y = tableHead(header(cls.name, false));
    cls.rows.forEach((r, i) => {
      if (y + ROW > H - 22) {
        doc.addPage();
        y = tableHead(header(cls.name, true));
      }
      if (i % 2 === 1) {
        doc.setFillColor(243, 246, 249);
        doc.rect(M, y, W - 2 * M, ROW, "F");
      }
      if (r.situation === "no_scan" || r.situation === "pending") {
        doc.setFillColor(r.situation === "no_scan" ? 253 : 255, r.situation === "no_scan" ? 236 : 246, r.situation === "no_scan" ? 238 : 224);
        doc.rect(M, y, W - 2 * M, ROW, "F");
      }
      let x = M;
      for (const c of cols) {
        doc.setFont("helvetica", c.bold ? "bold" : "normal");
        doc.setFontSize(c.bold ? 9 : 8.5);
        const t = fit(c.get(r, i), c.w);
        const tx = c.align === "left" ? x + 1.5 : c.align === "right" ? x + c.w - 1.5 : x + c.w / 2;
        doc.text(t, tx, y + 4.1, { align: c.align });
        x += c.w;
      }
      y += ROW;
    });
    doc.setDrawColor(200);
    doc.setLineWidth(0.2);
    doc.line(M, y, W - M, y);

    // resumo da turma
    const st = stats(cls.rows, ev);
    const means = secs.map((_, k) => {
      const v = cls.rows.map((r) => (r.situation === "ok" ? r.grade?.sections[k]?.score : null)).filter((x): x is number => typeof x === "number");
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    });
    if (y + 16 > H - 12) {
      doc.addPage();
      y = header(cls.name, true);
    }
    y += 5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    const resumo = [
      `Estudantes: ${st.students}`, `com nota: ${st.graded}`, st.pending ? `revisão pendente: ${st.pending}` : "", st.noScan ? `sem cartão: ${st.noScan}` : "",
      `média geral: ${fmt(st.mean, 2)}`,
    ].filter(Boolean).join("   ·   ");
    doc.text(resumo, M, y);
    if (secs.length) {
      y += 4.5;
      doc.text(fit(`Médias: ${secs.map((s, k) => `${s.name} ${fmt(means[k], 2)}`).join("   ·   ")}`, W - 2 * M), M, y);
    }
  });

  // rodapé em todas as páginas
  const pages = doc.getNumberOfPages();
  const when = now.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(120);
    const rule = ev.rounding === "half_step" && ev.scaleMode === "normalized" ? "Notas pela tabela da escola (0,5 mais próximo). " : "";
    doc.text(`${rule}Gerado em ${when}.`, M, H - 7);
    doc.text(`Página ${p} de ${pages}`, W - M, H - 7, { align: "right" });
  }
  doc.setTextColor(0);
  return doc;
}
