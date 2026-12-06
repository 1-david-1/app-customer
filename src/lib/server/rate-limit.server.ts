// Server-only: Begrenzung von Absendungen über die Datenbankfunktion check_rate_limit.
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

async function hashKey(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest).slice(0, 8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** IP-Adresse des Aufrufers (hinter Cloudflare oder einem Proxy). Wird nie im Klartext gespeichert. */
export function clientIp(): string {
  const headers = getRequest()?.headers;
  const forwarded = headers?.get("x-forwarded-for")?.split(",")[0]?.trim();
  return headers?.get("cf-connecting-ip") || forwarded || headers?.get("x-real-ip") || "unknown";
}

export type RateLimitInput = { action: string; key: string; max: number; windowSeconds: number };

/**
 * true = erlaubt (und mitgezählt), false = Limit überschritten.
 * Fällt die Prüfung aus, wird durchgelassen: eine echte Anfrage darf nie an der Begrenzung scheitern.
 */
export async function checkRateLimit({ action, key, max, windowSeconds }: RateLimitInput): Promise<boolean> {
  try {
    const { data, error } = await supabaseAdmin.rpc("check_rate_limit", {
      _bucket: `${action}:${await hashKey(key)}`,
      _max: max,
      _window_seconds: windowSeconds,
    });
    if (error) throw error;
    return data !== false;
  } catch (err) {
    console.error("[rate-limit] Prüfung nicht möglich, Anfrage wird durchgelassen:", (err as Error)?.message);
    return true;
  }
}
