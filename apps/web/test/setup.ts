import "@testing-library/jest-dom/vitest";

// A jsdom-ban nincs IntersectionObserver; a Motion `whileInView` (pl. ScrollDivider) kéri. A stub sosem jelez
// láthatóságot, így a görgetésre induló animációk a tesztben a kezdőállapotban maradnak.
if (!("IntersectionObserver" in globalThis)) {
  class IntersectionObserverStub {
    readonly root = null;
    readonly rootMargin = "";
    readonly thresholds = [];
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }
  globalThis.IntersectionObserver =
    IntersectionObserverStub as unknown as typeof IntersectionObserver;
}
