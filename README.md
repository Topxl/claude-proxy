# claude-proxy

Proxy local qui expose le CLI `claude` (Claude Code) derriere une API HTTP
compatible avec l'API Messages d'Anthropic. Tout client qui sait parler a
Anthropic (SDK, passerelle, outil de test) peut ainsi piloter le CLI sans
connaitre son protocole propre.

## Pourquoi

Le CLI `claude` gere l'authentification, l'abonnement et l'execution d'outils,
mais ne parle pas l'API HTTP d'Anthropic. Ce proxy fait le pont : il recoit une
requete `POST /v1/messages`, lance un process `claude` par tour, et renvoie la
reponse au format attendu, en streaming (SSE) ou en JSON.

## Ce qu'il apporte

- **Compatibilite API** : `POST /v1/messages` et `/v1/messages/count_tokens`,
  streaming SSE ou reponse JSON unique.
- **Relais d'outils MCP** : le process `claude` survit a la reponse HTTP quand
  il est suspendu sur un appel d'outil. L'outil est servi par le proxy lui-meme
  via `/outil`, sans process ni socket supplementaires. Timeout 16 min.
- **Chainage de sessions** : chaque tour est relie au precedent via `--resume`,
  reconstruit a partir de l'historique envoye par le client. La table des
  chainons survit a un redemarrage du proxy (persistee sur disque).
- **Familles de conversation** : empreinte sur la tete du prompt systeme pour
  separer les conversations concurrentes (ex. calcul du titre vs reponse reelle).
  Evite les corruptions de session quand deux chaines partagent les memes messages.
- **Kill de groupe** : `killpg(-pid)` au lieu de `child.kill()`. Emporte les
  descendants (sous-agents, OpenCLI, Playwright) et ne laisse plus d'orphelins.
- **Economie de contexte** : le socle systeme est restreint aux outils reellement
  utilises, les sorties d'outils sont plafonnees, les images normalisees.
- **Dossier de travail par sujet** : un topic peut pointer vers son propre
  dossier de projet (donc son `CLAUDE.md` et ses hooks), resolu a chaque tour.
- **Concurrence dimensionnee** : plafond calcule sur la RAM et la pression CPU
  (PSI), file d'attente FIFO, refus net (HTTP 529) plutot qu'attente infinie.
- **Robustesse** : retry sur pannes transitoires, detection des erreurs fatales
  (auth, credit), timeout d'inactivite rearme a chaque signe de vie.

## Prerequis

- Node.js >= 18
- Le CLI `claude` installe et authentifie (`claude` dans le PATH)

## Demarrage

Installer la seule dependance (express) avec le gestionnaire de paquets de ton
choix, en respectant le lockfile fourni, puis lancer :

```bash
pnpm install --frozen-lockfile
pnpm start
```

Le proxy ecoute sur le port `8000` par defaut.

## Configuration (variables d'environnement)

| Variable | Defaut | Role |
|---|---|---|
| `PORT` | `8000` | Port d'ecoute |
| `CLAUDE_BIN` | `claude` | Binaire du CLI |
| `CLAUDE_SETTINGS` | `./claude-settings.json` | Reglages passes au CLI |
| `CLAUDE_TIMEOUT_MS` | `300000` | Timeout d'un tour (streaming) |
| `CLAUDE_TIMEOUT_RELAIS_MS` | `960000` | Timeout du mode relais d'outils MCP |
| `CLAUDE_MAX_CONCURRENCY` | auto | Force le plafond de concurrence |
| `CLAUDE_RESERVE_GB` | `6` | RAM reservee au systeme |
| `CLAUDE_EFFORT` | vide | Niveau de raisonnement par defaut |

## Modele et suffixes

Le nom de modele accepte trois suffixes optionnels, cumulables (`opus-high-toolrelay`) :

- `-<effort>` (ex. `-high`) : niveau de raisonnement.
- `-notools` : la cible repond en texte seul, sans acces aux outils.
- `-toolrelay` : le client execute lui-meme ses outils. Le proxy les expose au CLI en MCP et renvoie de vrais blocs `tool_use` (voir `tool-relay.js`).

## Endpoints

- `POST /v1/messages` (et `/anthropic/v1/messages`)
- `POST /outil` : traitement d'outil MCP suspendu (mode relais)
- `POST /v1/messages/count_tokens`
- `GET /encours` : tours en vol
- `POST /steer` `{topic, texte}` : message arrive pendant un tour, ecrit sur le stdin du CLI de ce topic. 200 = injecte, 409 = aucun tour en vol (le client garde sa file). Le CLI le lit au prochain resultat d'outil, ou enchaine un tour dans le meme process : une seule reponse. `PROXY_STEER=0` coupe. Test reel : `tests/steer-reel.sh` contre un proxy de test.
- `GET /health` : etat du proxy

## Licence

MIT. Voir [LICENSE](LICENSE).
