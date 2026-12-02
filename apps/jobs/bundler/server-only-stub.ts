/**
 * Célzott esbuild-plugin a Trigger.dev buildhez: kizárólag a `server-only` modult oldja fel üres modulra.
 * A `server-only` a Next.js-en kívül (Node, `react-server` feltétel nélkül) importáláskor hibát dob, a
 * `@kg/woo-client/rest` belépési pontja viszont ezzel jelzi, hogy csak szerveren futhat. A többi csomag
 * (pl. `react-dom/server`) a normál feltételekkel oldódik fel.
 *
 * Az esbuild nem közvetlen függősége az `apps/jobs`-nak, ezért a plugin a `Plugin` API szükséges részét
 * strukturálisan írja le; a Trigger.dev `registerPlugin` ennek megfelelő esbuild-pluginként kapja meg.
 */
type StubPluginBuild = {
  onResolve(options: { filter: RegExp }, callback: () => { path: string; namespace: string }): void;
  onLoad(
    options: { filter: RegExp; namespace: string },
    callback: () => { contents: string; loader: "js" },
  ): void;
};

export const SERVER_ONLY_STUB_NAMESPACE = "kg-server-only-stub";

export const serverOnlyStubPlugin = {
  name: "kg-server-only-stub",
  setup(build: StubPluginBuild) {
    build.onResolve({ filter: /^server-only$/ }, () => ({
      path: "server-only",
      namespace: SERVER_ONLY_STUB_NAMESPACE,
    }));
    build.onLoad({ filter: /.*/, namespace: SERVER_ONLY_STUB_NAMESPACE }, () => ({
      contents: "export {};",
      loader: "js",
    }));
  },
};
