import { describe, expect, it } from "vitest";

import { SERVER_ONLY_STUB_NAMESPACE, serverOnlyStubPlugin } from "./server-only-stub";

describe("serverOnlyStubPlugin", () => {
  it("csak a pontos `server-only` importot oldja fel, üres ES-modulra", () => {
    const resolvers: Array<{ filter: RegExp; resolve: () => unknown }> = [];
    const loaders: Array<{ filter: RegExp; namespace: string; load: () => unknown }> = [];

    serverOnlyStubPlugin.setup({
      onResolve: (options, callback) =>
        resolvers.push({ filter: options.filter, resolve: callback }),
      onLoad: (options, callback) =>
        loaders.push({ filter: options.filter, namespace: options.namespace, load: callback }),
    });

    expect(resolvers).toHaveLength(1);
    const [resolver] = resolvers;
    expect(resolver!.filter.test("server-only")).toBe(true);
    for (const other of ["react-dom/server", "server-only/index.js", "react", "client-only"]) {
      expect(resolver!.filter.test(other)).toBe(false);
    }
    expect(resolver!.resolve()).toEqual({
      path: "server-only",
      namespace: SERVER_ONLY_STUB_NAMESPACE,
    });
    expect(loaders).toEqual([
      { filter: /.*/, namespace: SERVER_ONLY_STUB_NAMESPACE, load: expect.any(Function) },
    ]);
    expect(loaders[0]!.load()).toEqual({ contents: "export {};", loader: "js" });
  });
});
