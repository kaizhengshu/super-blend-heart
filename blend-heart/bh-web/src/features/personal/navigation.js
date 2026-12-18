export const PERSONAL_PANEL_EVENT = "rongrong-personal-panel";

/** Keep in-page settings/toolbox actions from remounting the current chat view. */
export function openPersonalPanel(router, panel) {
  if (!["settings", "toolbox"].includes(panel)) return;
  if (router.currentRoute.value.path === "/agent/companion") {
    window.dispatchEvent(new CustomEvent(PERSONAL_PANEL_EVENT, { detail: panel }));
    return;
  }
  return router.push({ path: "/agent/companion", query: { panel } });
}
