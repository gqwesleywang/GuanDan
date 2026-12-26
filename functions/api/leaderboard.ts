interface Env {
  LOBBY_HUB: DurableObjectNamespace;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const id = context.env.LOBBY_HUB.idFromName('global-lobby');
  const stub = context.env.LOBBY_HUB.get(id);
  return stub.fetch('https://lobby-hub/internal/leaderboard', { method: 'GET' });
};
