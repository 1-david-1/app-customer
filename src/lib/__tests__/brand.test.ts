import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { srcFiles } from "./helpers/src-files";

describe("Markenname", () => {
  it("Markenname steht nur in brand.ts", () => {
    const hits = srcFiles().filter(
      (f) =>
        !f.endsWith("brand.ts") &&
        !f.includes("__tests__") &&
        readFileSync(f, "utf8").includes("GreenDesk"),
    );
    expect(hits).toEqual([]);
  });

  it("keine Reste des Originals", () => {
    const hits = srcFiles().filter(
      (f) => !f.includes("__tests__") && /GreenMatch|garten-buddy/i.test(readFileSync(f, "utf8")),
    );
    expect(hits).toEqual([]);
  });
});
