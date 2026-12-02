import { createGroq } from '@ai-sdk/groq';

export const CHAT_MODEL_ID =
  process.env.GROQ_CHAT_MODEL?.trim() || 'openai/gpt-oss-120b';
export const RETRIEVAL_MODE = 'BM25 local lexical';

export function resolveGroqApiKey(request?: Request): string | undefined {
  const headerKey = request?.headers.get('x-groq-api-key')?.trim();
  if (headerKey && !headerKey.startsWith('your_')) return headerKey;
  const envKey = process.env.GROQ_API_KEY?.trim();
  if (!envKey || envKey.startsWith('your_')) return undefined;
  return envKey;
}

export function getChatModel(request?: Request) {
  const apiKey = resolveGroqApiKey(request);
  if (!apiKey) {
    throw new MissingApiKeyError(
      'Groq API key is not configured. Set GROQ_API_KEY in your environment or add your key in Settings.'
    );
  }
  return createGroq({ apiKey })(CHAT_MODEL_ID);
}

export class MissingApiKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingApiKeyError';
  }
}
