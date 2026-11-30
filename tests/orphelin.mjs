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
// 8. 2e restart pendant la reprise : l'orphelin doit rester reprenable (perdu le 30/11, restart de 21:32:41).
writeFileSync(`${D}/gateway_state.json`, JSON.stringify({ gateway_state: 'draining' }));
await raccrocher('Hermes QG, thread: 1010', 'tour long');
await pause(300);
const avant8 = lancements().length;
const corps8 = JSON.stringify({ model: 'claude-opus-5', max_tokens: 100, stream: true, system: 'Hermes QG, thread: 1010',
  messages: [{ role: 'user', content: 'un' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: 'tour long' },
    { role: 'user', content: '[System note: The previous turn was interrupted by a gateway restart; the gateway is now back online.]' }] });
{
  const ac = new AbortController();
  const r8 = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps8, signal: ac.signal });
  const dec = new TextDecoder(); let vu = '';
  for await (const c of r8.body) { vu += dec.decode(c); if (vu.includes('AAA')) break; }
  ac.abort();
}
await pause(300);
const l8 = lancements();
verifie(vivant(l8[l8.length - 1]), '2e restart pendant la reprise : fils vivant');
writeFileSync(`${D}/gateway_state.json`, JSON.stringify({ gateway_state: 'running' }));
const t8 = await (await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps8 })).text();
verifie(nb(t8, /AAA/g) === 1 && nb(t8, /BBB/g) === 1 && lancements().length === avant8, '2e reprise : orphelin retrouve, suite livree, aucun second CLI');
// 9. sous-taches delegate_task : sans topic, 1 seul message. 2 soeurs coupees par la relance
// doivent survivre toutes les deux, et le gateway relit chaque resultat par /orphelins/resultat.
writeFileSync(`${D}/gateway_state.json`, JSON.stringify({ gateway_state: 'draining' }));
const enfant = async (but) => {
  const ac = new AbortController();
  const r9 = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: ac.signal,
    body: JSON.stringify({ model: 'claude-opus-5', max_tokens: 100, stream: true, system: 'You are a focused subagent.',
      messages: [{ role: 'user', content: but }] }) });
  // Le proxy retient le texte d'une sous-tache jusqu'a la fin : on coupe au bout de 800 ms.
  await pause(800);
  ac.abort();
  r9.body.cancel().catch(() => {});
};
const avant9 = lancements().length;
await Promise.all([enfant('Sous-tache numero un : audite le module paiement'), enfant('Sous-tache numero deux : audite le module stock')]);
await pause(300);
const l9 = lancements().slice(avant9);
verifie(l9.length === 2 && l9.every(vivant), 'soeurs sans topic : 2 fils vivants apres la relance');
writeFileSync(`${D}/gateway_state.json`, JSON.stringify({ gateway_state: 'running' }));
const R = 'http://127.0.0.1:8981/orphelins/resultat';
const lire = (texte) => fetch(R, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ texte, attendre_ms: 10_000 }) }).then(async (x) => ({ code: x.status, ...(await x.json()) }));
const [a, b] = await Promise.all([lire('Sous-tache numero un : audite le module paiement'), lire('Sous-tache numero deux : audite le module stock')]);
verifie(a.code === 200 && a.etat === 'fini' && a.texte === 'AAABBB' && b.code === 200 && b.texte === 'AAABBB', 'resultat : chaque soeur rendue en entier');
verifie((await lire('Sous-tache numero un : audite le module paiement')).code === 404, 'resultat : orphelin libere apres lecture (404)');
verifie((await lire('demande que personne na lancee')).code === 404, 'resultat : demande inconnue, 404');
verifie(lancements().length === avant9 + 2, 'resultat : aucun CLI relance');
// 10. sous-tache relancee par un hook Stop : reponse, outil, 2e reponse. Seule la derniere part.
{
  const avant10 = lancements().length;
  const t10 = await (await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'claude-opus-5', max_tokens: 100, stream: true, system: 'You are a focused subagent.',
      messages: [{ role: 'user', content: 'Sous-tache DOUBLE : reponds deux fois' }] }) })).text();
  verifie(nb(t10, /AAA/g) === 0 && nb(t10, /BBB/g) === 1 && lancements().length === avant10 + 1, 'sous-tache : seul le dernier segment livre');
  const t11 = await (await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: corps('Hermes QG, thread: 1111', 'DOUBLE hors sous-tache') })).text();
  verifie(nb(t11, /AAA/g) === 1 && nb(t11, /BBB/g) === 1, 'tour normal : tout le texte reste livre');
}
process.exit(echecs ? 1 : 0);
