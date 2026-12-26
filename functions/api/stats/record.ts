interface Env {
  LOBBY_HUB: DurableObjectNamespace;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const raw = await context.request.text();
  if (raw.length > 8192) {
    return Response.json({ ok: false, error: 'PAYLOAD_TOO_LARGE' }, { status: 413 });
  }
  const id = context.env.LOBBY_HUB.idFromName('global-lobby');
  const stub = context.env.LOBBY_HUB.get(id);
  return stub.fetch('https://lobby-hub/internal/stats/record', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: raw,
  });
};
