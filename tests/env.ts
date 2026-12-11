export async function withEnv(values: Record<string, string | undefined>, run: () => Promise<void>): Promise<void> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(values)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

export const LIVE_ENV: Record<string, string | undefined> = {
  VERIFICATION_MODE: 'live',
  GEOAPIFY_API_KEY: 'test-key-do-not-leak',
  VERIFICATION_PROVIDER: undefined,
  VERIFICATION_DAILY_BUDGET: '2000',
  VERIFICATION_STREET_THRESHOLD: undefined,
};
