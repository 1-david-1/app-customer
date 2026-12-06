import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Alle Dateien unter `src` (rekursiv), ohne die generierte routeTree.gen.ts. */
export function srcFiles(dir = "src"): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...srcFiles(p));
    else if (name !== "routeTree.gen.ts") out.push(p);
  }
  return out;
}
