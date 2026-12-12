import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { Camera, CloudUpload, Eye, RotateCcw, Trash2 } from "lucide-react";
import { db, type Evaluation, type Scan } from "../../db/db";
import { SCAN_STATUS } from "../../lib/format";
import { discardScan, resolveDuplicate, retryScan } from "../../services/actions";
import { enqueueFiles } from "../../services/processing";
import { Alert, Badge, Button, Card, Progress, Select, Spinner, Table, cx, td, th, useToast } from "../../components/ui";
import CameraScanner from "../../components/CameraScanner";

const FILTERS: Record<string, { label: string; statuses?: Scan["status"][] }> = {
  revisar: { label: "Precisam de atenção", statuses: ["needs_review", "unidentified", "duplicate", "error"] },
  todos: { label: "Todas as fotos" },
  ok: { label: "Corrigidas", statuses: ["read", "reviewed"] },
};
const ATTENTION = ["needs_review", "unidentified", "duplicate"];

export default function CorrectionStep({ ev }: { ev: Evaluation }) {
  const t = useToast();
  const [filter, setFilter] = useState("revisar");
  const [upload, setUpload] = useState<{ done: number; total: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const [camera, setCamera] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const data = useLiveQuery(async () => {
    const scans = await db.scans.where("evaluationId").equals(ev.id).toArray();
    const sheets = new Map((await db.sheets.where("evaluationId").equals(ev.id).toArray()).map((s) => [s.id, s]));
    scans.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { scans, sheets };
  }, [ev.id]);
  if (!data) return <Spinner />;
  const { scans, sheets } = data;
  const count = (...st: string[]) => scans.filter((s) => st.includes(s.status)).length;
  const total = scans.filter((s) => !["discarded", "superseded"].includes(s.status)).length;
  const queued = count("queued", "processing");
  const attention = count("needs_review", "unidentified", "duplicate", "error");
  const corrected = count("read", "reviewed");
  const shown = scans.filter((s) => (FILTERS[filter].statuses ? FILTERS[filter].statuses!.includes(s.status) : !["discarded", "superseded"].includes(s.status)) || (filter === "revisar" && ["queued", "processing"].includes(s.status)));

  const send = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (!arr.length) return;
    setUpload({ done: 0, total: arr.length });
    try {
      const r = await enqueueFiles(ev.id, arr, (done, tot) => setUpload({ done, total: tot }));
      t.ok(`${arr.length} arquivo(s) recebido(s). A correção acontece em segundo plano.`);
      if (r.duplicates) t.warn(`${r.duplicates} foto(s) já tinham sido enviadas.`);
      if (r.rejected) t.warn(`${r.rejected} arquivo(s) ignorado(s): formato não suportado ou maior que 30 MB.`);
    } catch (e) {
      t.err(e);
    } finally {
      setUpload(null);
    }
  };

  return (
    <div className="space-y-6">
      {!ev.key && <Alert tone="amber">Sem gabarito: as fotos serão lidas, mas as notas só aparecem depois de cadastrar o gabarito (etapa 1).</Alert>}
      <div className="flex flex-col items-start gap-3 rounded-lg border border-gray-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium text-gray-800">Fotografar com a câmera</p>
          <p className="text-xs text-gray-500">Aponte para um cartão de cada vez. A foto é tirada sozinha quando a folha inteira aparece e fica parada.</p>
        </div>
        <Button icon={<Camera className="h-4 w-4" />} onClick={() => setCamera(true)}>Abrir câmera</Button>
      </div>
      {camera && <CameraScanner ev={ev} onClose={() => setCamera(false)} />}
      <div
        onDragOver={(x) => { x.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(x) => { x.preventDefault(); setDrag(false); send(x.dataTransfer.files); }}
        onClick={() => !upload && inputRef.current?.click()}
        className={cx("flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed bg-white p-8 text-center transition", drag ? "border-marca-500 bg-marca-50" : "border-gray-300 hover:border-marca-400")}>
        <CloudUpload className="h-9 w-9 text-marca-600" />
        {upload ? (
          <div className="w-full max-w-md">
            <p className="mb-2 text-sm text-gray-700">Recebendo {upload.done} de {upload.total}...</p>
            <Progress value={upload.done / upload.total} />
          </div>
        ) : (
          <>
            <p className="text-sm font-medium text-gray-700">Ou arraste as fotos dos cartões aqui (ou clique para escolher)</p>
            <p className="text-xs text-gray-500">Uma foto por cartão, folha inteira (os 4 quadrados pretos aparecendo), de frente e com boa luz. Também aceita PDF escaneado.</p>
          </>
        )}
        <input ref={inputRef} type="file" multiple accept="image/*,.pdf" className="hidden" onChange={(x) => { if (x.target.files) send(x.target.files); x.target.value = ""; }} />
      </div>

      {total > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Box label="Fotos" value={total} />
          <Box label="Corrigidas" value={corrected} tone="text-emerald-700" />
          <Box label="Na fila" value={queued} tone={queued ? "text-marca-700" : undefined} />
          <Box label="Precisam de atenção" value={attention} tone={attention ? "text-amber-700" : undefined} />
        </div>
      )}
      {queued > 0 && <div><Progress value={(total - queued) / total} /><p className="mt-1 text-xs text-gray-500">Corrigindo... pode continuar usando o app.</p></div>}

      {total > 0 && (
        <Card padded={false} title="Fotos" actions={<Select value={filter} onChange={(x) => setFilter(x.target.value)} className="w-52 py-1.5">{Object.entries(FILTERS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>}>
          {!shown.length ? <p className="p-6 text-center text-sm text-gray-500">{filter === "revisar" ? "Nada precisa da sua atenção." : "Nenhuma foto."}</p> : (
            <Table>
              <thead><tr><th className={th}>Estudante</th><th className={th}>Situação</th><th className={th}>Arquivo</th><th className={th}></th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map((s) => {
                  const sh = s.sheetId ? sheets.get(s.sheetId) : undefined;
                  return (
                    <tr key={s.id} className="hover:bg-gray-50">
                      <td className={td}>{sh ? <>{sh.studentName}<span className="block text-xs text-gray-500">{sh.classroomName}</span></> : <span className="text-gray-400">-</span>}</td>
                      <td className={td + " max-w-xs"}>
                        <Badge tone={SCAN_STATUS[s.status]?.tone}>{SCAN_STATUS[s.status]?.label}</Badge>
                        {s.errorMessage && <p className="mt-1 text-xs text-gray-500">{s.errorMessage}</p>}
                      </td>
                      <td className={td + " max-w-[12rem] truncate text-xs text-gray-500"} title={s.fileName}>{s.fileName}</td>
                      <td className={td + " whitespace-nowrap text-right"}>
                        {["read", "needs_review", "reviewed", "unidentified", "superseded"].includes(s.status) || (s.status === "duplicate" && s.duplicateReason === "same_sheet") ? (
                          <Link to={`/avaliacoes/${ev.id}/leitura/${s.id}`}><Button size="sm" variant={ATTENTION.includes(s.status) ? "primary" : "secondary"} icon={<Eye className="h-4 w-4" />}>
                            {s.status === "needs_review" ? "Revisar" : s.status === "unidentified" ? "Identificar" : s.status === "duplicate" ? "Decidir" : "Ver"}
                          </Button></Link>
                        ) : null}
                        {s.status === "duplicate" && s.duplicateReason === "same_file" && (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => resolveDuplicate(s.id, "keep_old")}>Descartar</Button>
                            <Button size="sm" variant="ghost" onClick={() => resolveDuplicate(s.id, "process")}>Corrigir mesmo assim</Button>
                          </>
                        )}
                        {["error", "unidentified"].includes(s.status) && <Button size="sm" variant="ghost" icon={<RotateCcw className="h-4 w-4" />} onClick={() => retryScan(s.id)}>Tentar de novo</Button>}
                        {s.status === "error" && <Button size="sm" variant="ghost" aria-label="Descartar" onClick={() => discardScan(s.id)}><Trash2 className="h-4 w-4 text-rose-600" /></Button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}

function Box({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className={cx("mt-1 text-2xl font-semibold tabular-nums", tone || "text-gray-900")}>{value}</p>
    </div>
  );
}
