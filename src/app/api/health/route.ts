import { NextResponse } from 'next/server';
import { CHAT_MODEL_ID, RETRIEVAL_MODE, resolveGroqApiKey } from '@/lib/ai-provider';
import { isPostgresEnabled } from '@/lib/storage';

export async function GET(request: Request) {
  const hasChatApiKey = Boolean(resolveGroqApiKey(request));
  const storageMode = isPostgresEnabled()
    ? 'postgres-pgvector'
    : 'zero-config-hybrid';

  return NextResponse.json({
    ok: true,
    hasChatApiKey,
    storageMode,
    models: {
      chat: CHAT_MODEL_ID,
      retrieval: RETRIEVAL_MODE,
    },
  });
}
