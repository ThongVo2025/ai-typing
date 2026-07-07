import type { SettingsApi } from '../../shared/types';

declare global {
  interface Window {
    settingsApi: SettingsApi;
  }
}

export {};
