import { nextHidden } from "./hide-on-scroll";

describe("nextHidden", () => {
  it("a lap tetején mindig látszik a menü", () => {
    expect(nextHidden(true, 300, 40)).toBe(false);
    expect(nextHidden(true, 60, 80)).toBe(false);
  });

  it("lefelé görgetve elrejti, felfelé görgetve megmutatja", () => {
    expect(nextHidden(false, 200, 260)).toBe(true);
    expect(nextHidden(true, 600, 540)).toBe(false);
  });

  it("a tűrésen belüli elmozdulás nem vált állapotot", () => {
    expect(nextHidden(false, 500, 504)).toBe(false);
    expect(nextHidden(true, 500, 496)).toBe(true);
  });
});
