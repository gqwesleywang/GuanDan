interface Env {
  LOBBY_HUB: DurableObjectNamespace;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const id = context.env.LOBBY_HUB.idFromName('global-lobby');
  const stub = context.env.LOBBY_HUB.get(id);
  return stub.fetch(context.request);
};
