import { z } from 'zod';

export type AuthMode = 'login' | 'signup' | 'forgot';

export function authFormSchema(mode: AuthMode) {
  return z.object({
    email: z.string().trim().email('Enter a valid email address').max(255),
    password:
      mode === 'forgot'
        ? z.string().max(128).optional().default('')
        : mode === 'signup'
          ? z.string().min(8, 'Use at least 8 characters').max(128)
          : z.string().min(1, 'Enter your password').max(128),
    name: mode === 'signup' ? z.string().trim().min(2, 'Enter your full name').max(100) : z.string().optional().default(''),
  });
}

export function parseAuthForm(mode: AuthMode, values: { email: unknown; password?: unknown; name?: unknown }) {
  return authFormSchema(mode).safeParse({
    email: values.email,
    password: values.password ?? '',
    name: values.name ?? '',
  });
}
