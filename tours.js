// Etat disque d'un tour : le CLI ecrit son flux dans un fichier, pas dans un
// tube. Le proxy suit ce fichier ; un autre proxy peut donc reprendre le tour
// si le premier s'arrete (voir "orphelins persistants" dans server.js).
import {
  mkdirSync, openSync, closeSync, readSync, writeFileSync, readFileSync, readdirSync,
  rmSync, statSync, existsSync, renameSync,
} from 'node:fs';
import { StringDecoder } from 'node:string_decoder';
import os from 'node:os';
import path from 'node:path';

export const TOURS_DIR = process.env.TOURS_DIR || path.join(os.homedir(), '.cache', 'claude-proxy', 'tours');
export const FLUX_MAX = Number(process.env.TOUR_FLUX_MAX) || 32 * 1024 * 1024;
export const TOURS_MAX = Number(process.env.TOURS_MAX) || 20;

export function ouvrirTour(id) {
  const dir = path.join(TOURS_DIR, id);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return {
    dir,
    fdOut: openSync(path.join(dir, 'flux.jsonl'), 'a'),
    fdErr: openSync(path.join(dir, 'stderr.txt'), 'a'),
  };
}

export function ecrireMeta(dir, patch) {
  const f = path.join(dir, 'meta.json');
  let m = {};
  try { m = JSON.parse(readFileSync(f, 'utf8')); } catch { /* neuf */ }
  writeFileSync(`${f}.tmp`, JSON.stringify({ ...m, ...patch }));
  renameSync(`${f}.tmp`, f);
}

export function lireMeta(dir) {
  try { return JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { return null; }
}

export function supprimerTour(dir) {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* deja parti */ }
}

/** Fin du fichier d'erreurs (64 Ko max). */
export function lireFin(fichier, max = 65536) {
  try {
    const t = statSync(fichier).size;
    const fd = openSync(fichier, 'r');
    const buf = Buffer.alloc(Math.min(t, max));
    readSync(fd, buf, 0, buf.length, Math.max(0, t - buf.length));
    closeSync(fd);
    return buf.toString('utf8');
  } catch { return ''; }
}

/** Le pid est-il encore le CLI de ce tour (et non un pid reutilise) ? */
export function cliVivant(pid, tour) {
  try {
    process.kill(pid, 0);
    return readFileSync(`/proc/${pid}/environ`, 'latin1').includes(`PROXY_TOUR=${tour}`);
  } catch { return false; }
}

export function procVivant(pid) { return Boolean(pid) && existsSync(`/proc/${pid}`); }

/**
 * Suit un fichier qui grandit. onData recoit des chaines. drain() lit le reste ;
 * stop() arrete le minuteur. Au-dela de `max` octets : onDepasse (une fois).
 */
export function suivreFichier(fichier, { onData, onDepasse, depart = 0, max = FLUX_MAX, pas = 40 }) {
  const dec = new StringDecoder('utf8');
  let pos = depart;
  let depasse = false;
  const fd = openSync(fichier, 'r');
  const lire = () => {
    const buf = Buffer.alloc(65536);
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, pos);
      if (n <= 0) break;
      pos += n;
      onData(dec.write(buf.subarray(0, n)));
    }
    if (pos > max && !depasse) { depasse = true; onDepasse?.(); }
  };
  const minuteur = setInterval(() => { try { lire(); } catch { /* fichier supprime */ } }, pas);
  return {
    drain() { try { lire(); } catch { /* idem */ } },
    stop() { clearInterval(minuteur); try { closeSync(fd); } catch { /* deja ferme */ } },
  };
}

/**
 * Rejoue le flux brut du CLI en texte de reponse, comme handleEvent le fait en
 * direct : texte, ligne vide apres un outil, journal d'outils si `trace`.
 * shortcut: pas de steer (reprise apres coupure mid-turn), voir limites du chantier.
 */
export class LecteurFlux {
  constructor({ trace = false, filtre = null, ligneOutil = () => '' } = {}) {
    Object.assign(this, { trace, filtre, ligneOutil });
    this.tampon = ''; this.full = ''; this.result = null; this.fini = false;
    this.outilDepuisTexte = false; this.aSeparer = false; this.outil = null; this.dernier = '';
  }

  push(chunk) {
    this.tampon += chunk;
    let sortie = '';
    let i;
    while ((i = this.tampon.indexOf('\n')) !== -1) {
      const ligne = this.tampon.slice(0, i).trim();
      this.tampon = this.tampon.slice(i + 1);
      if (!ligne) continue;
      let evt;
      try { evt = JSON.parse(ligne); } catch { continue; }
      sortie += this.evenement(evt);
    }
    return sortie;
  }

  evenement(evt) {
    if (evt.type === 'result') { this.result = evt; this.fini = true; return ''; }
    const e = evt.type === 'stream_event' ? evt.event : null;
    if (!e) return '';
    if (e.type === 'content_block_start') {
      const cb = e.content_block || {};
      this.outil = cb.type === 'tool_use' ? { name: cb.name || 'outil', input: '' } : null;
      if (cb.type === 'tool_use') this.outilDepuisTexte = true;
      else if (cb.type === 'text' && this.outilDepuisTexte) { this.outilDepuisTexte = false; this.aSeparer = true; }
    } else if (e.type === 'content_block_delta') {
      const d = e.delta || {};
      if (d.type === 'text_delta' && d.text) {
        let s = '';
        if (this.aSeparer) { this.aSeparer = false; if (this.full.trim()) { this.full += '\n\n'; s += '\n\n'; } }
        this.full += d.text;
        return s + (this.filtre ? this.filtre.push(d.text) : d.text);
      }
      if (d.type === 'input_json_delta' && this.outil && d.partial_json) this.outil.input += d.partial_json;
    } else if (e.type === 'content_block_stop' && this.outil && this.trace) {
      const l = this.ligneOutil(this.outil.name, this.outil.input);
      this.outil = null;
      if (l && l !== this.dernier) { this.dernier = l; return `${l}\n`; }
    }
    return '';
  }
}

/** Supprime les tours perimes, borne leur nombre. `proprios` : pids de proxys vivants a respecter. */
export function balayer({ ttlMs, kill = () => {}, adoptes = new Set() }) {
  let noms = [];
  try { noms = readdirSync(TOURS_DIR); } catch { return; }
  const now = Date.now();
  const lignes = [];
  for (const nom of noms) {
    const dir = path.join(TOURS_DIR, nom);
    const m = lireMeta(dir);
    let mtime = 0;
    try { mtime = statSync(path.join(dir, 'flux.jsonl')).mtimeMs; } catch { try { mtime = statSync(dir).mtimeMs; } catch { continue; } }
    const ref = Math.max(mtime, m?.detacheTs || 0);
    const proprioVivant = m && m.proprietaire !== process.pid && procVivant(m.proprietaire) && !m.detache;
    if (m?.proprietaire === process.pid && !m.detache) continue; // tour de ce proxy, il le nettoie
    if (proprioVivant) continue;
    const vivant = m ? cliVivant(m.pid, m.tour) : false;
    if (now - ref > ttlMs) {
      if (vivant) kill(m);
      supprimerTour(dir); adoptes.delete(nom);
      continue;
    }
    if (m?.reclame && !vivant) { supprimerTour(dir); continue; }
    lignes.push({ dir, ref, vivant });
  }
  // Borne du disque : les plus vieux d'abord, jamais un CLI vivant.
  const surplus = lignes.length - TOURS_MAX;
  if (surplus > 0) {
    lignes.filter((l) => !l.vivant).sort((a, b) => a.ref - b.ref).slice(0, surplus).forEach((l) => supprimerTour(l.dir));
  }
}
