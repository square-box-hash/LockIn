const esbuild = require('esbuild');
// The sandbox forces egress through a proxy; Node's fetch ignores proxy env vars,
// so route undici's global dispatcher through it for this test only.
try {
  const { EnvHttpProxyAgent, setGlobalDispatcher } = require('undici');
  setGlobalDispatcher(new EnvHttpProxyAgent());
} catch (e) { console.warn('no undici:', e.message); }
const http = require('http');

async function boot(env) {
  Object.assign(process.env, env);
  const out = await esbuild.build({
    entryPoints: ['api/mentor.ts'],
    bundle: true, platform: 'node', format: 'esm', write: false, target: 'node20',
  });
  const code = out.outputFiles[0].text;
  const mod = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  const handler = mod.default;
  const server = http.createServer((req, res) => { handler(req, res); });
  await new Promise((r) => server.listen(0, r));
  return { server, port: server.address().port };
}

async function call(port, method, body, headers = {}) {
  const res = await fetch(`http://localhost:${port}/api/mentor`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

(async () => {
  const results = {};

  // 1. no key
  delete process.env.GEMINI_API_KEY;
  let { server, port } = await boot({});
  results.noKeyGet = await call(port, 'GET');
  results.noKeyPost = await call(port, 'POST', { message: 'hi', stage: 1, question: {} });
  results.badMethod = await call(port, 'PUT');
  results.badBody = await call(port, 'POST', null);
  results.emptyMessage = await call(port, 'POST', { stage: 1, question: {} });
  server.close();

  // 2. key present but invalid: proves the request reaches Google
  ({ server, port } = await boot({ GEMINI_API_KEY: 'test-invalid-key', GEMINI_MODEL: 'gemini-3.8-flash' }));
  results.withKeyGet = await call(port, 'GET');
  results.withKeyPost = await call(port, 'POST', {
    message: 'what does moment of inertia depend on?',
    stage: 1,
    question: { subject: 'Physics', topic: 'Moment of inertia', stem: 'sphere', concept: 'mass distribution', hint: '2/5 MR^2', solution: 'I=2/5MR^2' },
  });
  server.close();

  // 3. stub Gemini so the success path (parse -> 200) is covered too
  ({ server, port } = await boot({ GEMINI_API_KEY: 'stub-key', GEMINI_MODEL: 'gemini-3.8-flash' }));
  const realFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('generativelanguage.googleapis.com')) {
      captured = { url: String(url), body: JSON.parse(init.body) };
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"reply":"Which term grows with distance from the axis?","stage":2,"offTopic":false}' }] } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return realFetch(url, init);
  };
  results.stubPost = await call(port, 'POST', {
    message: 'mass and distance?',
    stage: 1,
    question: { subject: 'Physics', topic: 'Moment of inertia', stem: 'sphere', concept: 'mass distribution', hint: '2/5 MR^2', solution: 'I=2/5MR^2' },
  });
  results.stubRequest = {
    hasKeyInUrl: captured?.url.includes('key=stub-key') ?? false,
    modelInUrl: captured?.url.includes('/models/gemini-3.8-flash:generateContent') ?? false,
    hasSystemInstruction: Boolean(captured?.body?.systemInstruction?.parts?.[0]?.text),
    hasResponseSchema: Boolean(captured?.body?.generationConfig?.responseSchema),
    jsonMime: captured?.body?.generationConfig?.responseMimeType,
    stageInPrompt: (captured?.body?.contents?.[0]?.parts?.[0]?.text ?? '').includes('Current stage: 1 of 4'),
  };
  globalThis.fetch = realFetch;
  server.close();

  console.log(JSON.stringify(results, null, 2));
  process.exit(0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
