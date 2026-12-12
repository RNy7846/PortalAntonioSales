import { useEffect, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { Alert, Spinner, ToastProvider } from "./components/ui";
import { db, ensureSetup, recoverInterrupted } from "./db/db";
import { ChooseMode, ModeContext } from "./components/mode";
import { useUsuario } from "./portal/PortalGate";
import { startProcessing } from "./services/processing";
import Home from "./pages/Home";
import Classrooms from "./pages/Classrooms";
import ClassroomDetail from "./pages/ClassroomDetail";
import EvaluationForm from "./pages/EvaluationForm";
import EvaluationDetail from "./pages/EvaluationDetail";
import ScanReview from "./pages/ScanReview";
import SettingsPage from "./pages/Settings";

export default function App() {
  const { usuario } = useUsuario();
  const [ready, setReady] = useState<"loading" | "ok" | "error">("loading");
  useEffect(() => {
    // Coordenação começa no modo Coordenação; professores e PCAs, no modo Professor (dá para trocar em Configurações)
    ensureSetup(usuario.perfil === "Coordenacao" ? "coordenacao" : "professor", "E.E.M.T.I. Antônio Sales")
      .then(recoverInterrupted)
      .then(() => {
        setReady("ok");
        startProcessing();
      })
      .catch((e) => {
        console.error(e);
        setReady("error");
      });
  }, []);
  const settings = useLiveQuery(() => (ready === "ok" ? db.settings.get("app") : undefined), [ready]);
  if (ready === "loading" || (ready === "ok" && !settings)) return <Spinner />;
  if (ready === "error")
    return (
      <div className="mx-auto mt-20 max-w-lg p-4">
        <Alert tone="red" title="Não foi possível abrir o banco de dados do navegador">
          Verifique se o navegador não está em modo anônimo/privado e se o armazenamento de sites está permitido.
        </Alert>
      </div>
    );
  if (!settings!.mode) return <ChooseMode />;
  return (
    <ModeContext.Provider value={settings!.mode}>
    <HashRouter>
      <ToastProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="avaliacoes/nova" element={<EvaluationForm />} />
            <Route path="avaliacoes/:id" element={<EvaluationDetail />} />
            <Route path="avaliacoes/:id/leitura/:scanId" element={<ScanReview />} />
            <Route path="turmas" element={<Classrooms />} />
            <Route path="turmas/:id" element={<ClassroomDetail />} />
            <Route path="configuracoes" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </ToastProvider>
    </HashRouter>
    </ModeContext.Provider>
  );
}
