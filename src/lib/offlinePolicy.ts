/** App-shell caching is never active in editor previews or native asset servers. */
export function isOfflineWorkerRefused(hostname: string, inIframe: boolean, production: boolean, disabled: boolean, native: boolean): boolean {
  const host = hostname.toLowerCase();
  const label = host.split('.')[0] ?? '';
  const previewDomain = /\.(lovable\.app|gpt-eng\.com|gptengineer\.run)$/.test(host);
  return !production || inIframe || disabled || native ||
    (previewDomain && /^(?:id-preview|preview)(?:-[a-z0-9]+)?--.+$/.test(label)) ||
    (previewDomain && /^project--.+-dev$/.test(label)) ||
    /(^|\.)(lovableproject\.com|lovableproject-dev\.com|beta\.lovable\.dev)$/.test(host);
}

export function offlineDocumentPaths(current: string): string[] {
  if (current.startsWith("/~oauth") || current.startsWith("/api/")) return [];
  return [...new Set(["/", "/downloads", "/library", current])];
}
