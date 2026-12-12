/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// A correção de cartões é publicada dentro do Portal, na pasta /correcao (GitHub Pages, "Deploy from a branch").
// base "./": funciona em https://<usuario>.github.io/<repositorio>/correcao/ sem configurar o nome do repositório.
// O login e o servidor são os do Portal: a página carrega ../js/api.js em tempo de execução.
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  worker: { format: "es" },
  build: { outDir: "../correcao", emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  test: { include: ["testes/**/*.test.ts"], environment: "node", testTimeout: 120000 },
});
