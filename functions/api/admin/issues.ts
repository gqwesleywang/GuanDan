import { verifyObserverRequest } from '../../../src/shared/observer.ts';

interface Env {
  LOBBY_HUB: DurableObjectNamespace;
  OBSERVER_KEY?: string;
}

export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const denied = verifyObserverRequest(context.request, context.env.OBSERVER_KEY);
  if (denied) return denied;

  const raw = await context.request.text();
  if (raw.length > 8192) {
    return Response.json({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, { status: 413 });
  }
  const id = context.env.LOBBY_HUB.idFromName('global-lobby');
  const stub = context.env.LOBBY_HUB.get(id);
  return stub.fetch('https://lobby-hub/internal/issues', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: raw,
  });
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const denied = verifyObserverRequest(context.request, context.env.OBSERVER_KEY);
  if (denied) return denied;

  const id = context.env.LOBBY_HUB.idFromName('global-lobby');
  const stub = context.env.LOBBY_HUB.get(id);
  return stub.fetch('https://lobby-hub/internal/issues', { method: 'DELETE' });
};
