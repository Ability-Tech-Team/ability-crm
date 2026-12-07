import type { NextRequest } from 'next/server';
import { devApiProxyTarget } from '@/src/lib/devApiProxy';
import { forwardDevAuthCall } from '@/src/lib/devAuthProxy';

export const dynamic = 'force-dynamic';

/**
 * `next dev` only (404 otherwise): the dev proxy's `auth/` calls, forwarded
 * with the cookie made to fit `localhost` (src/lib/devAuthProxy.ts). The
 * rewrites in next.config.ts leave `auth/` paths to this handler.
 */
async function forward(
  request: NextRequest,
  { params }: { params: Promise<{ index: string; path: string[] }> },
) {
  const { index, path } = await params;
  return forwardDevAuthCall(
    request,
    devApiProxyTarget(index, process.env.API_ALLOWED_URLS),
    path,
  );
}

export const GET = forward;
export const POST = forward;
