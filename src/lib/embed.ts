/** Adresse des öffentlichen Formulars einer Firma und der Code zum Einbetten in deren Website. */

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function buildFormUrl(siteUrl: string, slug: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/anfrage/${slug}`;
}

export function buildEmbedSnippet(siteUrl: string, slug: string): string {
  const url = attr(buildFormUrl(siteUrl, slug));
  return `<iframe src="${url}" title="Anfrageformular" width="100%" height="900" style="border:0" loading="lazy"></iframe>`;
}
