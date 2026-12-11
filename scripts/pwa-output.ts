import path from "node:path";

/** Nitro chooses a different public directory on each deployment platform. */
export function pwaOutputPaths(clientDirectory: string) {
  const directory = path.resolve(clientDirectory);
  return { globDirectory: directory, swDest: path.join(directory, "sw.js") };
}