import { z } from 'zod';

const versionPattern = /^\d+(?:\.\d+){1,3}$/;

export const releaseManifestSchema = z.object({
  version: z.string().regex(versionPattern),
  releasedAt: z.string().datetime({ offset: true }),
  notes: z.string().trim().max(500),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  url: z
    .string()
    .url()
    .max(500)
    .refine((value) => {
      const url = new URL(value);
      return (url.protocol === 'https:' || url.protocol === 'http:') && url.username === '' && url.password === '';
    }, 'release url must be http or https without credentials'),
});
export type ReleaseManifest = z.infer<typeof releaseManifestSchema>;

export const installationUpdateSchema = z.object({
  currentVersion: z.string(),
  availableVersion: z.string().nullable(),
  releasedAt: z.string().nullable(),
  notes: z.string().nullable(),
  updateAvailable: z.boolean(),
  canApply: z.boolean(),
  state: z.enum(['idle', 'running', 'failed']),
  message: z.string().nullable(),
});
export type InstallationUpdate = z.infer<typeof installationUpdateSchema>;
