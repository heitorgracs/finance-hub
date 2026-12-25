export type SettingsTab = 'metas' | 'regras' | 'preferencias';

let requested: SettingsTab | null = null;

/** Which tab Configurações shows the next time it opens. */
export const requestSettingsTab = (tab: SettingsTab) => {
  requested = tab;
};
export const getRequestedSettingsTab = () => requested;
export const clearRequestedSettingsTab = () => {
  requested = null;
};
