import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pickStorage } from "@/lib/browser-storage";

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() {
      return m.size;
    },
  } as Storage;
}

describe("pickStorage", () => {
  it("liefert den Speicher, wenn er benutzbar ist, und hinterlässt keinen Testeintrag", () => {
    const s = memoryStorage();
    expect(pickStorage(() => s)).toBe(s);
    expect(s.length).toBe(0);
  });

  it("liefert undefined, wenn schon der Zugriff scheitert (blockierter Speicher im iframe)", () => {
    const blocked = () => {
      throw new DOMException("Access is denied for this document.", "SecurityError");
    };
    expect(pickStorage(blocked)).toBeUndefined();
  });

  it("liefert undefined, wenn Schreiben nicht möglich ist (gesperrt oder voll)", () => {
    const readOnly = {
      ...memoryStorage(),
      setItem: () => {
        throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
      },
    } as unknown as Storage;
    expect(pickStorage(() => readOnly)).toBeUndefined();
  });
});

describe("Supabase-Browser-Client", () => {
  it("greift nicht ungeschützt auf localStorage zu (sonst stürzt das eingebettete Formular ab)", () => {
    const src = readFileSync("src/integrations/supabase/client.ts", "utf8");
    expect(src).toContain("pickStorage");
    expect(/storage:\s*typeof window[^\n]*\?\s*localStorage/.test(src)).toBe(false);
  });
});
