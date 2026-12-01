import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // A `@kg/woo-client/rest` `server-only` importja Node-tesztben üres modul (a Trigger.dev build ugyanezt a
      // `react-server` feltétellel éri el, lásd `trigger.config.ts`).
      "server-only": fileURLToPath(new URL("./test/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});
