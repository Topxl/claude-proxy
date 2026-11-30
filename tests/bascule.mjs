// Bascule de modele : la 3e requete change de modele, le proxy doit ouvrir une
// session neuve (motif changement-modele) au lieu de reprendre le journal CLI.
const U = 'http://127.0.0.1:8978/v1/messages';
const post = async (model, messages) => {
  const r = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, max_tokens: 100, system: 'sys', messages }) });
  await r.text();
};
const a = { role: 'assistant', content: 'ok' };
const u = (n) => ({ role: 'user', content: `message ${n}` });
await post('claude-opus-5', [u(1)]);
await post('claude-opus-5', [u(1), a, u(2)]);
await post('claude-sonnet-5', [u(1), a, u(2), a, u(3)]);
await post('claude-sonnet-5', [u(1), a, u(2), a, u(3), a, u(4)]);
