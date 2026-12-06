/** E-Mail-Adressen werden für den Kundenabgleich getrimmt und klein geschrieben. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
