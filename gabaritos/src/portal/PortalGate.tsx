// A correção de cartões só abre para quem entrou no Portal. A sessão é conferida no servidor da escola
// (rota "sessao"); sem internet, vale a sessão ainda dentro da validade guardada pelo Portal.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { BookOpen, LogIn } from "lucide-react";
import { enderecoPortal, nomeBanco, sessaoPortal, type UsuarioPortal } from "./sessao";
import { codigoErro, portal } from "./portal";
import { Spinner } from "../components/ui";

type Estado = { tipo: "verificando" } | { tipo: "ok"; usuario: UsuarioPortal; offline: boolean } | { tipo: "fora"; motivo: string };

const UsuarioCtx = createContext<{ usuario: UsuarioPortal; offline: boolean } | null>(null);

export function useUsuario() {
  const v = useContext(UsuarioCtx);
  if (!v) throw new Error("useUsuario fora do PortalGate");
  return v;
}

export async function sairDoPortal() {
  try {
    (await portal()).encerrarSessao();
  } finally {
    location.href = enderecoPortal();
  }
}

export default function PortalGate({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<Estado>({ tipo: "verificando" });

  useEffect(() => {
    const s = sessaoPortal();
    // Sem login: vai direto para a entrada do Portal, que traz a pessoa de volta depois
    if (!s) {
      location.replace(enderecoPortal("?voltar=correcao"));
      return;
    }
    let vivo = true;
    portal()
      .then((m) => m.api.sessao())
      .then((r) => vivo && setEstado({ tipo: "ok", usuario: r.usuario, offline: false }))
      .catch((e) => {
        if (!vivo) return;
        const c = codigoErro(e);
        if (c === "REDE") setEstado({ tipo: "ok", usuario: s.usuario, offline: true });
        else if (c === "TOKEN" || c === "SEM_SESSAO") {
          // Sessão vencida no servidor: limpa a local (senão o Portal mandaria de volta para cá) e vai para a entrada do Portal
          portal().then((m) => m.encerrarSessao()).finally(() => location.replace(enderecoPortal("?voltar=correcao")));
        } else setEstado({ tipo: "fora", motivo: (e as Error).message });
      });
    return () => { vivo = false; };
  }, []);

  // Se outra pessoa entrar (ou alguém sair) no Portal em outra aba, recarrega: o banco local é de cada pessoa.
  useEffect(() => {
    const banco = nomeBanco();
    const conferir = () => { if (nomeBanco() !== banco) location.reload(); };
    window.addEventListener("storage", conferir);
    window.addEventListener("focus", conferir);
    return () => {
      window.removeEventListener("storage", conferir);
      window.removeEventListener("focus", conferir);
    };
  }, []);

  if (estado.tipo === "verificando") return <Spinner label="Conferindo o login no Portal..." />;
  if (estado.tipo === "fora") {
    return (
      <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
        <div className="mb-6 flex items-center gap-2.5">
          <BookOpen className="h-6 w-6 text-marca-600" strokeWidth={1.75} />
          <div>
            <h1 className="font-semibold leading-tight text-gray-900">E.E.M.T.I. Antônio Sales</h1>
            <p className="text-xs text-gray-500">Portal Pedagógico · Correção de cartões</p>
          </div>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <p className="text-sm text-gray-600">
            A correção é feita por quem tem login no Portal Pedagógico. Entre com o seu login e PIN e abra a aba <b>Correção</b>.
          </p>
          {estado.motivo && <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{estado.motivo}</p>}
          <a href={enderecoPortal("?voltar=correcao")}
            className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-marca-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-marca-700">
            <LogIn className="h-4 w-4" /> Entrar no Portal
          </a>
        </div>
      </div>
    );
  }
  return <UsuarioCtx.Provider value={{ usuario: estado.usuario, offline: estado.offline }}>{children}</UsuarioCtx.Provider>;
}
