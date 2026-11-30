import { z } from 'zod';
import { townSchema } from '../weather/weather.js';

export const uiSettingsSchema = z.strictObject({ schemaVersion: z.literal(1), town: townSchema.nullable(),
  theme: z.enum(['system', 'light', 'dark']) });
export type UiSettings = z.infer<typeof uiSettingsSchema>;
