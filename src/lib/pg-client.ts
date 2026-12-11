import { Client, type ClientConfig } from 'pg';

export function isLocalConnection(connectionString: string): boolean {
  return (
    connectionString.includes('localhost') ||
    connectionString.includes('127.0.0.1') ||
    connectionString.includes('/var/run/postgresql') ||
    connectionString.startsWith('postgres:///') ||
    connectionString.startsWith('postgresql:///')
  );
}

export function clientConfig(connectionString: string): ClientConfig {
  return {
    connectionString,
    ssl: isLocalConnection(connectionString) ? undefined : { rejectUnauthorized: true },
  };
}

export function createClient(connectionString: string): Client {
  return new Client(clientConfig(connectionString));
}

export function redactSecrets(message: string): string {
  return message
    .replace(/postgres(?:ql)?:\/\/\S+/gi, 'postgresql://[redacted]')
    .replace(/APP_PASSWORD\s*[=:]\s*\S+/gi, 'APP_PASSWORD=[redacted]')
    .replace(/GEOAPIFY_API_KEY\s*[=:]\s*\S+/gi, 'GEOAPIFY_API_KEY=[redacted]')
    .replace(/([?&]apiKey=)[^&\s'"]+/gi, '$1[redacted]');
}

export function unpooledUrl(): string {
  const url = process.env.DATABASE_URL_UNPOOLED;
  if (!url) throw new Error('DATABASE_URL_UNPOOLED is not set');
  return url;
}
