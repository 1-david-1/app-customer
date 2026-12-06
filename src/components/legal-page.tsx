import type { ReactNode } from "react";
import { BRAND_NAME } from "@/lib/brand";

/** Gemeinsamer Rahmen für Datenschutz und Impressum. Die Texte sind Platzhalter und müssen vor dem Start rechtlich geprüft werden. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <p className="text-sm font-semibold text-primary">{BRAND_NAME}</p>
      <h1 className="mt-1 text-2xl font-semibold text-foreground">{title}</h1>
      <p role="note" className="mt-4 rounded-md border border-amber-500/50 bg-amber-50 p-3 text-sm text-amber-900">
        Platzhalter: Dieser Text ist ein Gerüst und noch keine rechtsgültige Erklärung. Er muss vor dem Start von einem Anwalt geprüft
        und mit den echten Angaben gefüllt werden. Alles in [eckigen Klammern] ist zu ersetzen.
      </p>
      <div className="mt-6 space-y-6 text-sm leading-relaxed text-foreground">{children}</div>
    </main>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-1 text-base font-semibold">{title}</h2>
      <div className="space-y-2 text-muted-foreground">{children}</div>
    </section>
  );
}
