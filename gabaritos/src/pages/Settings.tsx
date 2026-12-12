import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { Download, HardDrive, ImageOff, Save, Upload } from "lucide-react";
import { DEFAULT_OMR, MODE_LABEL, db, type OMRParams } from "../db/db";
import { ModeOptions, setMode } from "../components/mode";
import { fmtDateTime } from "../lib/format";
import { exportBackup, importBackup, storageEstimate } from "../services/backup";
import { purgePhotos } from "../services/actions";
import { Alert, Button, Card, Field, Input, PageHeader, Spinner, saveBlob, useToast } from "../components/ui";

const OMR_FIELDS: { key: keyof OMRParams; label: string; hint: string; step: number }[] = [
  { key: "filledMin", label: "Preenchimento para considerar marcada", hint: "0 a 1. Padrão 0,70.", step: 0.01 },
  { key: "blankMax", label: "Preenchimento máximo de bolha vazia", hint: "Padrão 0,15.", step: 0.01 },
  { key: "erasureMin", label: "Limite para suspeita de rasura", hint: "Padrão 0,20.", step: 0.01 },
  { key: "reviewConfidence", label: "Confiança mínima para aceitar sozinho", hint: "Abaixo disso vai para revisão. Padrão 0,85.", step: 0.01 },
  { key: "minSharpness", label: "Nitidez mínima da foto", hint: "Padrão 25.", step: 1 },
];

export default function SettingsPage() {
  const t = useToast();
  const settings = useLiveQuery(() => db.settings.get("app"), []);
  const [school, setSchool] = useState("");
  const [omr, setOmr] = useState<OMRParams>(DEFAULT_OMR);
  const [usage, setUsage] = useState<Awaited<ReturnType<typeof storageEstimate>>>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (settings) {
      setSchool(settings.schoolName);
      setOmr(settings.omr);
    }
  }, [settings]);
  useEffect(() => {
    storageEstimate().then(setUsage);
  }, [busy]);
  if (!settings) return <Spinner />;

  const run = async (k: string, fn: () => Promise<void>) => {
    setBusy(k);
    try {
      await fn();
    } catch (e) {
      t.err(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader title="Configurações" />
      <div className="space-y-6">
        <Card title="Escola" actions={<Button icon={<Save className="h-4 w-4" />} onClick={() => run("school", async () => { await db.settings.update("app", { schoolName: school.trim() }); t.ok("Salvo."); })}>Salvar</Button>}>
          <Field label="Nome da escola (aparece nos cartões)"><Input value={school} onChange={(e) => setSchool(e.target.value)} placeholder="Ex.: EEM Professor Fulano" /></Field>
        </Card>

        <Card title="Modo de uso">
          <p className="mb-4 text-sm text-gray-600">Este aparelho está no modo <b>{MODE_LABEL[settings.mode ?? "coordenacao"]}</b>. Trocar o modo só muda os menus e as etapas; nenhum dado é apagado.</p>
          <ModeOptions current={settings.mode} busy={busy === "mode"} onPick={(m) => m !== settings.mode && run("mode", async () => { await setMode(m); t.ok(`Modo ${MODE_LABEL[m]} ativado.`); })} />
        </Card>

        <Card title={<span className="flex items-center gap-2"><HardDrive className="h-4 w-4" /> Backup dos dados</span>}>
          <p className="mb-4 text-sm text-gray-600">
            Turmas, avaliações, fotos e notas ficam <b>somente neste navegador, neste computador</b>. Limpar os dados do navegador apaga tudo.
            Baixe um backup regularmente e use-o para restaurar ou levar os dados para outro computador.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button icon={<Download className="h-4 w-4" />} loading={busy === "bk"} onClick={() => run("bk", async () => saveBlob(await exportBackup(true), `gabaritos_backup_${new Date().toISOString().slice(0, 10)}.zip`))}>Baixar backup completo</Button>
            <Button variant="secondary" loading={busy === "bk2"} onClick={() => run("bk2", async () => saveBlob(await exportBackup(false), `gabaritos_backup_sem_fotos_${new Date().toISOString().slice(0, 10)}.zip`))}>Backup sem fotos (menor)</Button>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
              <Upload className="h-4 w-4" /> Restaurar backup
              <input type="file" accept=".zip" className="hidden" onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f || !confirm("Restaurar este backup? Todos os dados atuais deste navegador serão substituídos.")) return;
                run("rs", async () => {
                  const r = await importBackup(f);
                  t.ok(`Backup restaurado: ${r.evaluations} avaliação(ões), ${r.students} estudante(s), ${r.photos} foto(s).`);
                });
              }} />
            </label>
          </div>
          <p className="mt-3 text-xs text-gray-500">
            Último backup: {settings.lastBackupAt ? fmtDateTime(settings.lastBackupAt) : "nunca"}
            {usage && ` · Espaço usado: ${usage.usedMb.toFixed(0)} MB${usage.persisted ? " · armazenamento protegido contra limpeza automática" : ""}`}
          </p>
          <div className="mt-4 border-t border-gray-100 pt-4">
            <Button variant="ghost" icon={<ImageOff className="h-4 w-4" />} onClick={() => confirm("Apagar as fotos de todas as avaliações? Respostas e notas continuam guardadas.") && run("ph", async () => { const n = await purgePhotos(); t.ok(`Fotos de ${n} leitura(s) apagadas.`); })}>Apagar todas as fotos (liberar espaço)</Button>
          </div>
        </Card>

        <details className="rounded-lg border border-gray-200 bg-white">
          <summary className="cursor-pointer px-5 py-3 text-sm font-semibold text-gray-700">Avançado: sensibilidade da leitura das marcações</summary>
          <div className="border-t border-gray-100 p-5">
            <Alert tone="amber">Só altere depois de testar com fotos reais. Os valores padrão foram calibrados com imagens simuladas. Vale para as próximas fotos.</Alert>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              {OMR_FIELDS.map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint}>
                  <Input type="number" step={f.step} value={omr[f.key]} onChange={(e) => setOmr({ ...omr, [f.key]: Number(e.target.value) })} />
                </Field>
              ))}
            </div>
            <div className="mt-4 flex gap-2">
              <Button onClick={() => run("omr", async () => {
                if (!(omr.blankMax < omr.erasureMin && omr.erasureMin < omr.filledMin && omr.filledMin < 1)) throw new Error("É preciso que: vazia < rasura < marcada < 1.");
                await db.settings.update("app", { omr });
                t.ok("Sensibilidade salva.");
              })}>Salvar</Button>
              <Button variant="ghost" onClick={() => setOmr(DEFAULT_OMR)}>Restaurar padrões</Button>
            </div>
          </div>
        </details>
      </div>
    </>
  );
}
