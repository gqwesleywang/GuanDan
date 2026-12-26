import { verifyObserverRequest } from '../../src/shared/observer.ts';

interface Env {
  LOBBY_HUB: DurableObjectNamespace;
  OBSERVER_KEY?: string;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const denied = verifyObserverRequest(context.request, context.env.OBSERVER_KEY);
  if (denied) return denied;

  const id = context.env.LOBBY_HUB.idFromName('global-lobby');
  const stub = context.env.LOBBY_HUB.get(id);
  const res = await stub.fetch('https://lobby-hub/internal/observer', { method: 'GET' });
  if (res.status === 426) {
    return Response.json(
      {
        ok: false,
        code: 'WORKER_UPGRADE_REQUIRED',
        message: 'LobbyHub Durable Object 尚未同步更新，请先部署 Worker。',
      },
      { status: 502, headers: { 'Cache-Control': 'no-store' } },
    );
  }
  return res;
};
