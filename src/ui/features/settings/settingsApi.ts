import { invokeBridge } from '../../bootstrap/forge';
import {
  AppConfigInputSchema,
  AppConfigSchema,
  SettingsLoadResultSchema,
  type AppConfig,
  type AppConfigInput,
  type SettingsLoadResult,
} from './settingsSchema';

export const SETTINGS_QUERY_KEY = ['settings'] as const;

export interface SettingsApiClient {
  getSettings: () => Promise<SettingsLoadResult>;
  saveSettings: (input: AppConfigInput) => Promise<AppConfig>;
}

/**
 * Default Forge bridge implementation for Settings; parses every response with Zod.
 */
export function createBridgeSettingsClient(): SettingsApiClient {
  return {
    async getSettings(): Promise<SettingsLoadResult> {
      const raw = await invokeBridge<unknown>('getSettings');
      return SettingsLoadResultSchema.parse(raw);
    },
    async saveSettings(input: AppConfigInput): Promise<AppConfig> {
      const validated = AppConfigInputSchema.parse(input);
      const raw = await invokeBridge<unknown>('saveSettings', validated);
      return AppConfigSchema.parse(raw);
    },
  };
}
