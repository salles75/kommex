import { z } from 'zod';

import { permissionSchema } from './access';
import { roleSchema, uuidSchema } from './common';

export const loginRequestSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(200),
  organizationSlug: z.string().trim().min(2).max(120),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const firstAccessRequestSchema = z.object({
  organizationSlug: z.string().trim().min(2).max(120),
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8).max(200),
});
export type FirstAccessRequest = z.infer<typeof firstAccessRequestSchema>;

export const updateOwnProfileRequestSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  currentPassword: z.string().min(8).max(200),
  password: z.string().min(12).max(200).optional(),
});
export type UpdateOwnProfileRequest = z.infer<typeof updateOwnProfileRequestSchema>;

export const companyAccessSchema = z.object({
  name: z.string(),
  slug: z.string(),
  needsAdmin: z.boolean(),
});
export type CompanyAccess = z.infer<typeof companyAccessSchema>;

export const authResponseSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresInSeconds: z.number().int().positive(),
  user: z.object({
    id: uuidSchema,
    name: z.string(),
    email: z.string().email(),
    organizationId: uuidSchema,
    organizationSlug: z.string(),
    role: roleSchema,
  }),
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const meSchema = z.object({
  userId: uuidSchema,
  membershipId: uuidSchema,
  organizationId: uuidSchema,
  organizationSlug: z.string(),
  role: roleSchema,
  email: z.string().email(),
  permissions: z.array(permissionSchema).optional(),
});
export type Me = z.infer<typeof meSchema>;
