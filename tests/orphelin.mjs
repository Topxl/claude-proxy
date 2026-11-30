import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
const D = process.argv[2];
const U = 'http://127.0.0.1:8981/v1/messages';
const corps = (sys, dernier) => JSON.stringify({ model: 'claude-opus-5', max_tokens: 100, stream: true, system: sys,
  messages: [{ role: 'user', content: 'un' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: dernier }] });
const lancements = () => (existsSync(`${D}/lancements`) ? readFileSync(`${D}/lancements`, 'utf8').trim().split('\n').filter(Boolean) : []);
const vivant = (pid) => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let echecs = 0;
const verifie = (ok, msg) => { console.log(`${ok ? 'OK' : 'ECHEC'} : ${msg}`); if (!ok) echecs += 1; };

// Raccroche des qu'AAA est lu.
async function raccrocher(sys, dernier) {
  const ac = new AbortController();
  const r = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps(sys, dernier), signal: ac.signal });
  const dec = new TextDecoder(); let vu = '';
  for await (const c of r.body) { vu += dec.decode(c); if (vu.includes('AAA')) break; }
  ac.abort();
}

// 1. avec marqueur
writeFileSync(`${D}/marqueur`, String(Date.now()));
await raccrocher('sys A', 'tour long');
await pause(500);
const l1 = lancements();
verifie(l1.length === 1 && vivant(l1[0]), 'marqueur : fils vivant apres raccrochage');
const r = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps('sys A', '[reprise] tour long') });
const txt = await r.text();
const nb = (s, re) => (s.match(re) || []).length;
verifie(nb(txt, /AAA/g) === 1 && nb(txt, /BBB/g) === 1, 'rejeu : AAA et BBB une seule fois chacun');
verifie(nb(txt, /event: message_stop/g) === 1 && nb(txt, /event: message_start/g) === 1, 'rejeu : un message_start, un message_stop');
verifie(lancements().length === 1, 'rejeu : aucun second CLI lance');
// 2. orphelin libere : une 3e requete relance un CLI
const r3 = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps('sys A', 'encore') });
await r3.text();
verifie(lancements().length === 2, 'orphelin libere apres reprise : nouveau CLI');

// 3. sans marqueur
rmSync(`${D}/marqueur`);
await raccrocher('sys B', 'stop vj');
await pause(700);
const l3 = lancements();
verifie(!vivant(l3[l3.length - 1]), 'sans marqueur : fils tue');
// 4. reprise auto du gateway : historique change, note de reprise en dernier, meme topic
writeFileSync(`${D}/marqueur`, String(Date.now()));
await raccrocher('Hermes QG, thread: 777', 'tour long');
await pause(500);
const avant4 = lancements().length;
const corps4 = JSON.stringify({ model: 'claude-opus-5', max_tokens: 100, stream: true, system: 'Hermes QG, thread: 777',
  messages: [{ role: 'user', content: 'un' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'tour long' },
    { role: 'user', content: '[System note: The previous turn was interrupted by a gateway restart; the gateway is now back online.]' }] });
const t4 = await (await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps4 })).text();
verifie(nb(t4, /AAA/g) === 1 && nb(t4, /BBB/g) === 1 && lancements().length === avant4, 'reprise gateway : orphelin du topic repris, aucun second CLI');
rmSync(`${D}/marqueur`);
// 5. /restart Telegram : pas de marqueur, mais gateway_state.json dit "draining"
writeFileSync(`${D}/gateway_state.json`, JSON.stringify({ gateway_state: 'draining' }));
await raccrocher('Hermes QG, thread: 888', 'tour long');
await pause(500);
const l5 = lancements();
verifie(vivant(l5[l5.length - 1]), '/restart (drain sans marqueur) : fils vivant apres raccrochage');
writeFileSync(`${D}/gateway_state.json`, JSON.stringify({ gateway_state: 'running' }));
const t5 = await (await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps('Hermes QG, thread: 888', '[reprise] tour long') })).text();
verifie(nb(t5, /AAA/g) === 1 && lancements().length === l5.length, '/restart : orphelin repris, aucun second CLI');
// 6. gateway "running" sans marqueur : un raccrochage (/stop) tue toujours le fils
await raccrocher('sys C', 'stop vj 2');
await pause(700);
const l6 = lancements();
verifie(!vivant(l6[l6.length - 1]), 'running sans marqueur : fils tue');
// 7. reprise apres restart : l'ancien gateway a deja livre et persiste AAA (message assistant).
// Le rejeu ne doit pas renvoyer AAA, sinon Telegram l'affiche 2 fois (essai du 30/11).
writeFileSync(`${D}/gateway_state.json`, JSON.stringify({ gateway_state: 'draining' }));
await raccrocher('Hermes QG, thread: 999', 'tour long');
await pause(500);
writeFileSync(`${D}/gateway_state.json`, JSON.stringify({ gateway_state: 'running' }));
const avant7 = lancements().length;
const corps7 = JSON.stringify({ model: 'claude-opus-5', max_tokens: 100, stream: true, system: 'Hermes QG, thread: 999',
  messages: [{ role: 'user', content: 'un' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'tour long' },
    { role: 'assistant', content: 'AAA' },
    { role: 'user', content: '[System note: The previous turn was interrupted by a gateway restart; the gateway is now back online.]' }] });
const t7 = await (await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps7 })).text();
verifie(nb(t7, /AAA/g) === 0 && nb(t7, /BBB/g) === 1 && lancements().length === avant7, 'reprise : texte deja livre non rejoue, suite livree une fois');
process.exit(echecs ? 1 : 0);
