import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  accountId: "d51a8fde361e4be31db17d8c56737c1f",
  worker: {
    name: "rio",
    compatibilityDate: "2026-09-18",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "server/index.ts",
    workersDev: false,
    previewUrls: false,
    observability: {
      enabled: true,
      headSamplingRate: 1,
    },
    assets: {
      notFoundHandling: "none",
      runWorkerFirst: true,
    },
    domains: ["rio.hexly.ai"],
    env: {
      APP_ORIGIN: bindings.text("https://rio.hexly.ai"),
      ACCESS_TEAM: bindings.text("nocoo"),
      ACCESS_AUD: bindings.text("163761e9258c70919bb5f4044e5408152f7985e7eb08e2d39e6905bd9a0c8b29"),
      DB: bindings.d1({
        name: "rio",
        id: "065e4bc6-f491-4c1d-aac0-faba31ef70b6",
      }),
      VOICE_SESSIONS: bindings.durableObject({
        worker: "rio",
        exportName: "VoiceSession",
      }),
      VERSION: bindings.versionMetadata(),
      ASSETS: bindings.assets(),
      ENCRYPTION_KEY: bindings.secret(),
    },
    exports: {
      VoiceSession: exports.durableObject({
        storage: "sqlite",
      }),
    },
  },
});
