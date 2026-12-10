import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { errorPageOptions, renderErrorPage } from "./lib/error-page";
import { isHttpsRequest, securityHeaders } from "./lib/security-headers";
import { checkEnv, describeEnvProblems, mergeBuildEnv } from "./lib/server/env-check";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

const errorHtml = (error: unknown) =>
  renderErrorPage(
    errorPageOptions(
      {
        dev: import.meta.env.DEV,
        switchValue: typeof process !== "undefined" ? process.env.SHOW_ERROR_DETAILS : undefined,
      },
      error,
    ),
  );

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  const captured = consumeLastCapturedError();
  console.error(captured ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(errorHtml(captured ?? body), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/** Einmal pro Serverstart: fehlende oder noch nicht ausgefüllte Einstellungen verständlich ins Terminal schreiben. */
let envChecked = false;
function logEnvProblemsOnce(): void {
  if (envChecked || typeof process === "undefined") return;
  envChecked = true;
  const lines = describeEnvProblems(
    checkEnv(mergeBuildEnv(process.env, import.meta.env as Record<string, string | undefined>)),
  );
  if (lines.length > 0) console.warn(`[Einrichtung]\n  ${lines.join("\n  ")}`);
}

/**
 * Setzt die Standard-Sicherheitsheader (siehe src/lib/security-headers.ts). Setzt CSP_MODE=report-only
 * in der Umgebung, wird die CSP nur gemeldet statt erzwungen (zum vorsichtigen Einführen).
 */
function withSecurityHeaders(response: Response, request: Request): Response {
  if (response.status === 101) return response; // WebSocket-Upgrade nicht anfassen
  const url = new URL(request.url);
  const env = typeof process !== "undefined" ? process.env : ({} as Record<string, string | undefined>);
  const wanted = securityHeaders({
    pathname: url.pathname,
    isHttps: isHttpsRequest(url.protocol, request.headers.get("x-forwarded-proto")),
    supabaseUrl: env.SUPABASE_URL || env.VITE_SUPABASE_URL,
    reportOnly: env.CSP_MODE === "report-only",
  });
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(wanted)) {
    if (name === "Referrer-Policy" && headers.has(name)) continue; // bewusst gesetzte Werte behalten
    headers.set(name, value);
  }
  if (!("X-Frame-Options" in wanted)) headers.delete("X-Frame-Options");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    logEnvProblemsOnce();
    try {
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return withSecurityHeaders(await normalizeCatastrophicSsrResponse(response), request);
    } catch (error) {
      // Nur serverseitig loggen: Details (Pfade, Stacktrace) gehören nicht zum Client.
      console.error(error);
      return withSecurityHeaders(
        new Response(errorHtml(error), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        request,
      );
    }
  },
};
