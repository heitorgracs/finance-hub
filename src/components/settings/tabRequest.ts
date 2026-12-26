export type SettingsTab = 'metas' | 'regras' | 'preferencias';

/** For when Configurações is already open. */
export const SETTINGS_TAB_EVENT = 'finance-hub:settings-tab';

let requested: SettingsTab | null = null;

/** Which tab Configurações shows the next time it opens. */
export const requestSettingsTab = (tab: SettingsTab) => {
  requested = tab;
  window.dispatchEvent(new Event(SETTINGS_TAB_EVENT));
};
export const getRequestedSettingsTab = () => requested;
export const clearRequestedSettingsTab = () => {
  requested = null;
};
