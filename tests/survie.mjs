import { spawn } from 'node:child_process';
import { readFileSync, rmSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import net from 'node:net';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const D = '/tmp/proxytest-survie';
rmSync(D, { recursive: true, force: true }); mkdirSync(D, { recursive: true });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const vivant = (pid) => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const lancements = () => (existsSync(`${D}/lancements`) ? readFileSync(`${D}/lancements`, 'utf8').trim().split('\n').filter(Boolean) : []);
let echecs = 0;
const verifie = (ok, msg) => { console.log(`${ok ? 'OK' : 'ECHEC'} : ${msg}`); if (!ok) echecs += 1; };
const nb = (s, re) => (s.match(re) || []).length;

const port = await new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const U = `http://127.0.0.1:${port}/v1/messages`;
const procs = [];
function proxy(ms) {
  const p = spawn('node', [path.join(ICI, '../server.js')], {
    env: { ...process.env, HOME: D, PORT: String(port), CLAUDE_BIN: path.join(ICI, 'faux-claude-orphelin'), FAUX_DIR: D, FAUX_MS: String(ms),
      RELANCE_MARQUEUR: `${D}/pas-de-marqueur`, TOURS_DIR: `${D}/tours`, DRAIN_MS: '20000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  p.log = ''; p.stdout.on('data', (c) => { p.log += c; }); p.stderr.on('data', (c) => { p.log += c; });
  p.sorti = new Promise((r) => p.once('exit', r));
  procs.push(p);
  return p;
}
async function pret() {
  for (let i = 0; i < 100; i += 1) {
    try { await fetch(`http://127.0.0.1:${port}/`); return; } catch { await pause(100); }
  }
  throw new Error('proxy non joignable');
}
const corps = (sys, dernier) => JSON.stringify({ model: 'claude-opus-5', max_tokens: 100, stream: true, system: sys,
  messages: [{ role: 'user', content: 'un' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: dernier }] });
async function raccrocher(sys, dernier) {
  const ac = new AbortController();
  const r = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps(sys, dernier), signal: ac.signal });
  const dec = new TextDecoder(); let vu = '';
  const lecteur = r.body.getReader(); // pas de cancel : la connexion reste ouverte
  while (!vu.includes('AAA')) { const { value, done } = await lecteur.read(); if (done) break; vu += dec.decode(value); }
  lecteur.read().catch(() => {});
  return ac;
}
const toursPresents = () => (existsSync(`${D}/tours`) ? readdirSync(`${D}/tours`).length : 0);

try {
  // 1. SIGTERM pendant un tour, nouveau proxy pendant que le CLI travaille encore
  let p1 = proxy(5000); await pret();
  const ac1 = await raccrocher('sys A', 'tour long');
  const l1 = lancements();
  const t0 = Date.now();
  p1.kill('SIGTERM');
  await p1.sorti;
  verifie(Date.now() - t0 < 5000, `SIGTERM : le proxy sort vite (${Date.now() - t0} ms), sans attendre le CLI`);
  verifie(l1.length === 1 && vivant(l1[0]), 'SIGTERM : le faux CLI vit encore');
  ac1.abort();
  let p2 = proxy(5000); await pret();
  verifie(/retrouve sur disque/.test(p2.log), 'nouveau proxy : tour retrouve au demarrage');
  let r = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps('sys A', '[reprise] tour long') });
  let txt = await r.text();
  verifie(nb(txt, /AAA/g) === 1 && nb(txt, /BBB/g) === 1, 'rejeu : AAA et BBB une seule fois chacun');
  verifie(nb(txt, /event: message_start/g) === 1 && nb(txt, /event: message_stop/g) === 1, 'rejeu : un message_start, un message_stop');
  verifie(lancements().length === 1, 'rejeu : aucun second CLI');
  r = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps('sys A', 'tour long') });
  await r.text();
  verifie(lancements().length === 2, 'orphelin consomme : une requete suivante lance un nouveau CLI');

  // 2. SIGTERM, le CLI finit pendant que plus aucun proxy ne tourne
  p2.kill('SIGTERM'); await p2.sorti;
  p1 = proxy(2000); await pret();
  const ac2 = await raccrocher('sys C', 'tour court');
  const avant = lancements().length;
  p1.kill('SIGTERM'); await p1.sorti; ac2.abort();
  await pause(3000);
  p2 = proxy(2000); await pret();
  r = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps('sys C', '[reprise] tour court') });
  txt = await r.text();
  verifie(nb(txt, /AAA/g) === 1 && nb(txt, /BBB/g) === 1 && nb(txt, /event: message_stop/g) === 1, 'CLI fini entre deux proxys : tout le texte, une fois');
  verifie(lancements().length === avant, 'CLI fini entre deux proxys : aucun second CLI');

  // 3. bouton d'arret : pas de marqueur, le client raccroche, le CLI meurt
  const ac3 = await raccrocher('sys B', 'stop vj');
  const l3 = lancements(); const pid3 = l3[l3.length - 1];
  verifie(vivant(pid3), 'stop : CLI vivant avant le raccrochage');
  ac3.abort();
  await pause(1000);
  verifie(!vivant(pid3), 'stop : CLI tue apres raccrochage sans marqueur');

  // 4. stop sur un tour repris apres redemarrage
  const ac4 = await raccrocher('sys D', 'tour D');
  const l4 = lancements(); const pid4 = l4[l4.length - 1];
  p2.kill('SIGTERM'); await p2.sorti; ac4.abort();
  p1 = proxy(5000); await pret();
  const ac5 = new AbortController();
  const r5 = await fetch(U, { method: 'POST', headers: { 'content-type': 'application/json' }, body: corps('sys D', '[reprise] tour D'), signal: ac5.signal });
  const rd = r5.body.getReader(); await rd.read();
  verifie(vivant(pid4), 'stop apres reprise : CLI vivant avant le raccrochage');
  ac5.abort();
  await pause(1000);
  verifie(!vivant(pid4), 'stop apres reprise : CLI tue par le bouton d\'arret');
  p1.kill('SIGTERM'); await p1.sorti;
  await pause(300);
  verifie(toursPresents() <= 2, `dossiers de tours bornes (${toursPresents()})`);
} catch (e) { console.log(`ECHEC : ${e.stack}`); echecs += 1; }
finally {
  for (const p of procs) p.kill('SIGKILL');
  for (const pid of lancements()) { try { process.kill(Number(pid), 'SIGKILL'); } catch { /* mort */ } }
  rmSync(D, { recursive: true, force: true });
}
process.exit(echecs ? 1 : 0);
