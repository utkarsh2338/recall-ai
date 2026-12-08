export interface ServerEnv {
  GEMINI_API_KEY: string;
  QDRANT_URL: string;
  QDRANT_API_KEY: string;
  QDRANT_COLLECTION: string;
  COHERE_API_KEY: string;
}

export class EnvConfigurationError extends Error {
  public readonly missingKeys: string[];

  constructor(missingKeys: string[]) {
    super(
      `Missing required server environment variables: ${missingKeys.join(', ')}. Check your .env.local or deployment environment settings.`
    );
    this.name = 'EnvConfigurationError';
    this.missingKeys = missingKeys;
  }
}

let cachedEnv: ServerEnv | null = null;

/**
 * Validates and returns required server-side environment variables.
 * Throws EnvConfigurationError if any mandatory secret or endpoint is absent.
 */
export function getServerEnv(): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new Error('Security violation: getServerEnv() must never run in the browser.');
  }

  if (cachedEnv) {
    return cachedEnv;
  }

  const requiredKeys = [
    'GEMINI_API_KEY',
    'QDRANT_URL',
    'QDRANT_API_KEY',
    'COHERE_API_KEY',
  ] as const;

  const missing = requiredKeys.filter((key) => {
    const val = process.env[key];
    return !val || val.trim().length === 0;
  });

  if (missing.length > 0) {
    throw new EnvConfigurationError([...missing]);
  }

  const qdrantUrl = process.env.QDRANT_URL!.trim().replace(/\/+$/, '');
  try {
    new URL(qdrantUrl);
  } catch {
    throw new Error('Invalid QDRANT_URL format. Expected a valid HTTPS URL.');
  }

  cachedEnv = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY!.trim(),
    QDRANT_URL: qdrantUrl,
    QDRANT_API_KEY: process.env.QDRANT_API_KEY!.trim(),
    QDRANT_COLLECTION: (process.env.QDRANT_COLLECTION || 'mini_rag_chunks').trim(),
    COHERE_API_KEY: process.env.COHERE_API_KEY!.trim(),
  };

  return cachedEnv;
}

export function resetEnvCacheForTests(): void {
  cachedEnv = null;
}