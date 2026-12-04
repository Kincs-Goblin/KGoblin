import { splitAccent } from "./split-accent";

describe("splitAccent", () => {
  it("a kiemelt rész körül vágja a címet", () => {
    expect(splitAccent("Lépj be a Goblin kocsmájába", "Goblin kocsmájába")).toEqual({
      before: "Lépj be a ",
      accent: "Goblin kocsmájába",
      after: "",
    });
    expect(splitAccent("Lépj be a Goblin kocsmájába", "Goblin")).toEqual({
      before: "Lépj be a ",
      accent: "Goblin",
      after: " kocsmájába",
    });
  });

  it("kiemelés nélkül vagy idegen kiemelésnél null", () => {
    expect(splitAccent("Lépj be", undefined)).toBeNull();
    expect(splitAccent("Lépj be", "kocsma")).toBeNull();
  });
});
