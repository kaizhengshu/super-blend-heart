/** @typedef {{ rel: string, content: string, missing: boolean }} SourcePanel */

const EMPTY = { rel: "", content: "", missing: true };

/**
 * @param {Record<string, unknown>|null|undefined} cap
 * @param {SourcePanel|null|undefined} catalogFile
 * @returns {SourcePanel}
 */
export function resolveCapSourcePanel(cap, catalogFile) {
  if (cap?.paramFile && cap.paramFileContent) {
    return /** @type {SourcePanel} */ (cap.paramFileContent);
  }
  if (cap?.implFile && cap.implFileContent) {
    return /** @type {SourcePanel} */ (cap.implFileContent);
  }
  return catalogFile || EMPTY;
}

/**
 * @param {"overview"|string} id
 * @param {Record<string, unknown>|null|undefined} cap
 * @param {SourcePanel|null|undefined} catalogFile
 * @returns {SourcePanel}
 */
export function resolvePlatformSourcePanel(id, cap, catalogFile) {
  if (id === "overview") return catalogFile || EMPTY;
  return resolveCapSourcePanel(cap, catalogFile);
}
