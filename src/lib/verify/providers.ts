import { geoapifyProvider } from '@/lib/verify/geoapify';
import type { VerificationProvider } from '@/lib/verify/types';

/**
 * v0.1 registers Geoapify only. Google Address Validation is a documented
 * future option and is intentionally not registered (D-015).
 */
const PROVIDERS: Record<string, VerificationProvider> = {
  geoapify: geoapifyProvider,
};

export function resolveProvider(id: string): VerificationProvider | null {
  return PROVIDERS[id] ?? null;
}

export function registeredProviders(): string[] {
  return Object.keys(PROVIDERS);
}
