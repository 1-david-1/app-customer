// Server-only: Zugriffsschutz für den Cron-Endpunkt (/api/cron/run).

/** true nur, wenn ein Geheimnis konfiguriert ist und der Header genau damit übereinstimmt. */
export function isAuthorizedCron(header: string | null | undefined, secret: string | undefined): boolean {
  if (!secret || !header || header.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i++) diff |= header.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}
