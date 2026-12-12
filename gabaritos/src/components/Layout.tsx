// Moldura igual à do Portal Pedagógico: o mesmo cabeçalho (marca, abas dos módulos, pessoa, Sair) e a mesma
// barra da demonstração. "Correção" aparece como a aba ativa; as outras abas levam de volta ao Portal.
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useLiveQuery } from "dexie-react-hooks";
import { BookOpen, Loader2, LogOut, WifiOff } from "lucide-react";
import { MODE_LABEL, db } from "../db/db";
import { useMode } from "./mode";
import { cx } from "./ui";
import { sairDoPortal, useUsuario } from "../portal/PortalGate";
import { ROTULO_PERFIL, abasDoPortal, enderecoPortal, sessaoPortal, type Perfil, type UsuarioPortal } from "../portal/sessao";
import { portal, type UsuarioDemo } from "../portal/portal";

const NAV = [
  { to: "/", label: "Avaliações", match: (p: string) => p === "/" || p.startsWith("/avaliacoes") },
  { to: "/turmas", label: "Turmas", match: (p: string) => p.startsWith("/turmas"), coordOnly: true },
  { to: "/configuracoes", label: "Configurações", match: (p: string) => p.startsWith("/configuracoes") },
];

const ESCOLA = "E.E.M.T.I. Antônio Sales";

function detalheUsuario(u: UsuarioPortal) {
  const perfil = ROTULO_PERFIL[u.perfil];
  if (u.perfil === "Coordenacao") return perfil;
  return `${perfil} · ${u.disciplina && u.perfil === "Professor" ? u.disciplina : u.area}`;
}

async function sair() {
  if (window.confirm("Encerrar a sessão neste computador?")) await sairDoPortal();
}

export default function Layout() {
  const mode = useMode();
  const { pathname } = useLocation();
  const { usuario, offline } = useUsuario();
  const demo = !!sessaoPortal()?.demo;
  const busy = useLiveQuery(() => db.scans.where("status").anyOf("queued", "processing").count(), []);
  const abas = abasDoPortal(usuario);
  const status = demo ? { cor: "bg-amber-400", texto: "Demonstração" } : offline ? { cor: "bg-rose-400", texto: "Sem conexão" } : { cor: "bg-emerald-500", texto: "Conectado" };

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-gray-200 bg-white">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-5 px-4">
          <a href={enderecoPortal("#provas")} className="flex shrink-0 items-center gap-2" title="Portal Pedagógico">
            <BookOpen className="h-5 w-5 text-marca-600" strokeWidth={1.75} />
            <span className="font-semibold tracking-tight text-gray-900">{ESCOLA}</span>
          </a>
          <nav className="flex h-full gap-0.5 overflow-x-auto overflow-y-hidden" aria-label="Módulos">
            {abas.map(([rota, rotulo]) => (
              <a key={rota} href={enderecoPortal(`#${rota}`)} className="nav-link">{rotulo}</a>
            ))}
            <a href="./" className="nav-link" aria-current="page" title="Gerar cartões-resposta e corrigir pela câmera">Correção</a>
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <span className="hidden text-right leading-tight md:block">
              <span className="block text-sm text-gray-900">{usuario.nome}</span>
              <span className="block text-xs text-gray-500">{detalheUsuario(usuario)}</span>
            </span>
            <span className="hidden sm:block" title={status.texto}>
              <span className={cx("block h-1.5 w-1.5 rounded-full", status.cor)} />
              <span className="sr-only">{status.texto}</span>
            </span>
            <button type="button" onClick={sair} title="Encerrar a sessão neste computador"
              className="flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-gray-700 hover:bg-gray-100">
              <LogOut className="h-4 w-4" strokeWidth={1.75} /><span>Sair</span>
            </button>
          </div>
        </div>
      </header>
      {demo && <BarraDemo usuario={usuario} />}

      <main className="mx-auto max-w-7xl px-4 py-6">
        <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-gray-200">
          <nav className="flex gap-5 overflow-x-auto overflow-y-hidden" aria-label="Correção de cartões">
            {NAV.filter((n) => !n.coordOnly || mode === "coordenacao").map((n) => (
              <NavLink key={n.to} to={n.to}
                className={cx("-mb-px whitespace-nowrap border-b-2 pb-2 text-sm", n.match(pathname) ? "border-marca-600 font-medium text-gray-900" : "border-transparent text-gray-500 hover:text-gray-900")}>
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex flex-wrap items-center gap-3 pb-2 text-xs text-gray-500">
            {!!busy && <span className="inline-flex items-center gap-1.5 text-gray-700"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Corrigindo {busy} foto(s)...</span>}
            {offline && <span className="inline-flex items-center gap-1.5 text-amber-800" title="A correção continua; o envio de notas ao Portal espera a conexão."><WifiOff className="h-3.5 w-3.5" /> Sem internet</span>}
            <span>Modo {MODE_LABEL[mode]}</span>
          </div>
        </div>
        <Outlet />
        <p className="mt-10 text-xs text-gray-400">Fotos e correções ficam neste navegador, separadas por login. As notas vão para o Portal quando você usa "Enviar notas ao Portal".</p>
      </main>
    </div>
  );
}

/** A mesma barra "Demonstração · Visualizar como" do Portal. */
function BarraDemo({ usuario }: { usuario: UsuarioPortal }) {
  const [pessoas, setPessoas] = useState<UsuarioDemo[]>([]);
  useEffect(() => {
    portal().then((m) => setPessoas(m.usuariosDemo())).catch(() => setPessoas([]));
  }, []);
  const trocar = async (id: string) => {
    if (id === usuario.id) return;
    (await portal()).entrarDemoComo(id);
    location.reload();
  };
  const perfis: Perfil[] = ["Professor", "PCA", "Coordenacao"];
  const descricao = (p: UsuarioDemo) => (p.perfil === "Coordenacao" ? p.nome : `${p.nome} · ${p.perfil === "PCA" ? p.area : p.disciplina}`);
  const escolherPerfil = (perfil: Perfil) => {
    const alvo = pessoas.find((p) => p.perfil === perfil && (p.area === usuario.area || p.perfil === "Coordenacao")) || pessoas.find((p) => p.perfil === perfil);
    if (alvo) trocar(alvo.id);
  };
  return (
    <div className="border-b border-amber-100 bg-amber-50/60 text-sm">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-1.5">
        <span className="text-amber-900">Demonstração</span>
        <span className="text-gray-500">Visualizar como</span>
        <div className="inline-flex overflow-hidden rounded-md border border-gray-200 bg-white" role="group" aria-label="Perfil">
          {perfis.map((p) => (
            <button key={p} type="button" onClick={() => escolherPerfil(p)}
              className={cx("px-2.5 py-1 text-xs", p === usuario.perfil ? "bg-marca-600 text-white" : "text-gray-700 hover:bg-gray-50")}>
              {ROTULO_PERFIL[p]}
            </button>
          ))}
        </div>
        <select aria-label="Pessoa" value={usuario.id} onChange={(e) => trocar(e.target.value)}
          className="max-w-[260px] rounded-md border border-gray-200 bg-white px-2 py-1 text-xs">
          {pessoas.filter((p) => p.perfil === usuario.perfil).map((p) => <option key={p.id} value={p.id}>{descricao(p)}</option>)}
        </select>
      </div>
    </div>
  );
}
