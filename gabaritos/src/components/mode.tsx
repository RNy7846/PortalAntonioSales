import { createContext, useContext, useState } from "react";
import { ClipboardList, School } from "lucide-react";
import { db, type Mode } from "../db/db";
import { cx } from "./ui";

export const ModeContext = createContext<Mode>("coordenacao");
export const useMode = () => useContext(ModeContext);

export const MODE_INFO: Record<Mode, { title: string; text: string; icon: typeof School }> = {
  coordenacao: {
    title: "Coordenação",
    text: "Cadastra as turmas, cria as avaliações e imprime os cartões. Cada turma leva uma folha com os dados para o professor.",
    icon: School,
  },
  professor: {
    title: "Professor",
    text: "Lê a folha da turma entregue pela coordenação, corrige os cartões pela câmera ou por fotos e baixa a planilha de notas.",
    icon: ClipboardList,
  },
};

export async function setMode(mode: Mode) {
  await db.settings.update("app", { mode });
}

export function ModeOptions({ current, onPick, busy }: { current?: Mode; onPick: (m: Mode) => void; busy?: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(Object.keys(MODE_INFO) as Mode[]).map((m) => {
        const info = MODE_INFO[m];
        const active = current === m;
        return (
          <button key={m} disabled={busy} onClick={() => onPick(m)}
            className={cx("flex flex-col items-start gap-2 rounded-lg border bg-white p-5 text-left transition disabled:opacity-60", active ? "border-marca-600 ring-1 ring-marca-600" : "border-gray-200 hover:border-marca-400")}>
            <span className="flex items-center gap-2 text-base font-semibold text-gray-900"><info.icon className="h-5 w-5 text-marca-700" /> {info.title}</span>
            <span className="text-sm text-gray-600">{info.text}</span>
            {active && <span className="text-xs font-medium text-marca-700">Modo atual</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Primeira tela: cada aparelho escolhe se é da coordenação ou de um professor. */
export function ChooseMode() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-4 py-10">
      <h1 className="text-2xl font-semibold text-gray-900">Gabaritos</h1>
      <p className="mt-1 text-sm text-gray-600">Como este aparelho vai ser usado? Dá para trocar depois em Configurações.</p>
      <div className="mt-6">
        <ModeOptions busy={busy} onPick={async (m) => { setBusy(true); await setMode(m); }} />
      </div>
      <p className="mt-6 text-xs text-gray-500">Os dados ficam só neste aparelho. A coordenação passa as avaliações para o professor pela folha da turma, impressa junto com os cartões.</p>
    </div>
  );
}
