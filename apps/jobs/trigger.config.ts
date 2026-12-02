import { defineConfig } from "@trigger.dev/sdk";

import { serverOnlyStubPlugin } from "./bundler/server-only-stub";

export default defineConfig({
  project: "proj_kgoblin",
  runtime: "node",
  logLevel: "info",
  // A taskok maximális futásideje másodpercben (5 perc).
  maxDuration: 300,
  retries: {
    enabledInDev: false,
    default: {
      maxAttempts: 3,
      minTimeoutInMs: 1000,
      maxTimeoutInMs: 10000,
      factor: 2,
      randomize: true,
    },
  },
  dirs: ["./src/trigger"],
  build: {
    // A `@kg/woo-client/rest` belépési pontja `server-only`, ami a Next.js-en kívül hibát dob. Csak ezt az egy
    // modult cseréljük üresre; globális `react-server` feltétel nem kell, mert az pl. a `react-dom/server`-t is
    // az RSC-változatra oldaná (a KG-85 React Email renderelését eltörné).
    extensions: [
      {
        name: "kg-server-only-stub",
        onBuildStart(context) {
          context.registerPlugin(serverOnlyStubPlugin, { placement: "first" });
        },
      },
    ],
  },
});
