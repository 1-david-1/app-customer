import { describe, expect, it } from "vitest";
import { withTimeout } from "@/lib/timeout";

describe("withTimeout", () => {
  it("liefert den Wert, wenn es rechtzeitig fertig ist", async () => {
    expect(await withTimeout(Promise.resolve(42), 200)).toEqual({ timedOut: false, value: 42 });
  });
  it("meldet timedOut, wenn es zu lange dauert, und wartet nicht länger", async () => {
    const start = Date.now();
    const r = await withTimeout(new Promise<number>(() => {}), 40);
    expect(r).toEqual({ timedOut: true });
    expect(Date.now() - start).toBeLessThan(1000);
  });
  it("gibt Fehler der Zusage weiter", async () => {
    await expect(withTimeout(Promise.reject(new Error("kaputt")), 200)).rejects.toThrow("kaputt");
  });
});
