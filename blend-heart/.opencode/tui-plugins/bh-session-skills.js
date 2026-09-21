import { resolveSessionSkillLoad, sessionSkillCatalog } from '../lib/bh-session-skills-lib.js';
import fs from 'node:fs';
const debug = value => { if (process.env.BH_TUI_SKILLS_DEBUG) fs.appendFileSync(process.env.BH_TUI_SKILLS_DEBUG, JSON.stringify(value)+'\n'); };

/** Use the same catalog as the server tool; the native /skill endpoint has no session ID. */
export async function BhSessionSkillsTui(api) {
  debug({loaded:true, keys:Object.keys(api)});
  async function openSkills() {
    const route = api.route.current;
    debug({route,path:api.state.path});
    const sessionID = route.name === 'session' ? route.params?.sessionID : undefined;
    const root = api.state.path.directory;
    const client = api.scopedClient(api.workspace.current());
    try {
      const load = await resolveSessionSkillLoad(root, sessionID,
        id => client.session.get({ sessionID: id }));
      const catalog = sessionSkillCatalog(load);
      debug({sessionID, names:[...catalog.keys()], current:api.route.current});
      // A session switch during the parent lookup must not show the previous session's skills.
      if (api.route.current.params?.sessionID !== sessionID) return;
      const options = [...catalog.values()].map(skill => ({
        title: skill.name,
        value: skill.name,
        description: skill.description.replace(/\s+/g, ' ').trim(),
        category: 'Skills',
      }));
      api.ui.dialog.setSize('large');
      api.ui.dialog.replace(() => api.ui.DialogSelect({
        title: 'Skills · 当前会话',
        placeholder: 'Search skills…',
        options,
        onSelect: option => {
          api.ui.dialog.clear();
          // Do not turn this into a native global skill slash-command or submit the draft.
          void client.tui.appendPrompt({ text: `请使用 skill 工具加载 ${JSON.stringify(option.value)}。 ` });
        },
      }));
    } catch (error) {
      api.ui.toast({ title: 'Skills', message: String(error?.message || error), variant: 'error' });
    }
  }
  // 1.18 keymap layers let the same native command and /skills entry use our catalog.
  const dispose = api.keymap.registerLayer({
    priority: 100,
    commands: [{ namespace: 'palette', name: 'prompt.skills', title: 'Skills',
      category: 'Prompt', slashName: 'skills', run: openSkills }],
  });
  api.lifecycle.onDispose(dispose);
}

export default { id: 'bh.session-skills.tui', tui: BhSessionSkillsTui };
