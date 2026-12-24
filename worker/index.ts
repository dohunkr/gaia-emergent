import { WorldEngine, type Env } from './world-do';

export { WorldEngine };

// Permanent singleton ID — DO NOT rename this so research data persists forever across deploys.
const SINGLETON_WORLD_NAME = 'gaia-earth-v3';

function getWorldStub(env: Env): DurableObjectStub<WorldEngine> {
  const id = env.WORLD_ENGINE.idFromName(SINGLETON_WORLD_NAME);
  return env.WORLD_ENGINE.get(id, { locationHint: 'wnam' });
}

const ALLOWED_POST_PATHS = new Set([
  '/api/god/disaster',
  '/api/shaitan/state',
  '/api/shaitan/ability',
  '/api/chat/send',
]);

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/') || url.pathname === '/ws') {
      if (
        url.pathname.startsWith('/api/') &&
        request.method !== 'GET' &&
        request.method !== 'HEAD' &&
        !(request.method === 'POST' && ALLOWED_POST_PATHS.has(url.pathname))
      ) {
        return Response.json({ error: 'Method Not Allowed' }, { status: 405 });
      }
      const stub = getWorldStub(env);
      return stub.fetch(request);
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const stub = getWorldStub(env);
    await stub.fetch(new Request('https://gaia-emergent.internal/__internal/watchdog'));
  },
};
