export const onRequest: PagesFunction = async (context) => {
  const url = new URL(context.request.url);
  return Response.json(
    {
      hostIps: [],
      port: url.port ? Number(url.port) : 443,
      urls: [url.origin],
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
};
