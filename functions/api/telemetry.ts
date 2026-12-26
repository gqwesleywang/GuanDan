import { extractNetworkMeta } from '../../src/shared/observer.ts';

interface Env {
  LOBBY_HUB: DurableObjectNamespace;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const raw = await context.request.text();
  if (raw.length > 16_384) {
    return Response.json({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, { status: 413 });
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return Response.json({ ok: false, error: 'BAD_JSON' }, { status: 400 });
  }

  const id = context.env.LOBBY_HUB.idFromName('global-lobby');
  const stub = context.env.LOBBY_HUB.get(id);
  return stub.fetch('https://lobby-hub/internal/telemetry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: parsed,
      network: extractNetworkMeta(context.request),
    }),
  });
};
