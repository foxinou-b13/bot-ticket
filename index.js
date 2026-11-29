/**
 * index.js — fichier principal du bot
 * Bot Discord spécialisé dans le système de tickets.
 */

require('dotenv').config();
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { Client, Collection, Events, GatewayIntentBits, ActivityType } = require('discord.js');
const { MessageFlags } = require('discord.js');
const store = require('./utils/store');
const { genererBanniere } = require('./utils/banniere');
const ticket = require('./handlers/ticketHandler');
const emojis = require('./utils/emojis');
const { permissionsManquantes } = require('./utils/securite');

// ─── Gifs « ea_ » aux places des émojis standard (cartes, boutons, menus,
// embeds) : un seul hook sur les builders discord.js, voir utils/emotes-patch.
require('./utils/emotes-patch').appliquer();

// ─── Version du bot (vérifiable sur /health) ───
const VERSION = 'v2026-11-29-emotes-agrandies';
const { repondre, filetDeSecurite: poserFilet } = require('./utils/panneaux');

// ─── Journal de diagnostic ───
// Garde les 120 dernières lignes (logs ET erreurs) en mémoire, lisibles à distance
// sur /diagnostic. Indispensable pour comprendre un redémarrage surprise.
const JOURNAL = [];
function noter(ligne) {
  try {
    JOURNAL.push(`${new Date().toISOString().slice(11, 19)} ${ligne}`);
    if (JOURNAL.length > 120) JOURNAL.shift();
  } catch {}
}
for (const niveau of ['log', 'error', 'warn']) {
  const original = console[niveau].bind(console);
  console[niveau] = (...args) => {
    original(...args);
    try {
      noter(args.map(a => (a && a.stack) || String(a)).join(' ').slice(0, 400));
    } catch {}
  };
}

// ─── Vérification de la configuration ───
const token = (process.env.DISCORD_TOKEN || '').trim();
const clientId = (process.env.CLIENT_ID || '').trim();

if (!token || token.startsWith('colle_')) {
  console.error('❌ Le token du bot n\'est pas configuré dans le fichier .env');
  process.exit(1);
}
if (!clientId || clientId.startsWith('colle_')) {
  console.error('❌ Le CLIENT_ID n\'est pas configuré dans le fichier .env');
  process.exit(1);
}

// ─── Client Discord ───
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages],
});

// ─── Chargement des données sauvegardées ───
// (Mongo en ligne si MONGODB_URI est défini, sinon fichier local data.json)

// ─── Chargement des commandes ───
client.commands = new Collection();
const commandsPath = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'))) {
  const command = require(path.join(commandsPath, file));
  if ('data' in command && 'execute' in command) {
    client.commands.set(command.data.name, command);
    console.log(`📦 Commande chargée : /${command.data.name}`);
  }
}

// ─── Quand le bot est prêt ───
client.once(Events.ClientReady, async readyClient => {
  console.log(`✅ Bot connecté : ${readyClient.user.tag}`);
  console.log(`🌍 Présent sur ${readyClient.guilds.cache.size} serveur(s).`);

  // ─── Bibliothèque d'emotes : emojis d'application (globaux) ───
  // Créées une seule fois pour toute l'application : elles fonctionnent dans
  // tous les serveurs, sans import et sans Nitro. Reprise automatique si
  // Discord limite la cadence (429).
  emojis.synchroniserApplication(readyClient).then(r => {
    if (r && r.erreur) console.log(`🎨 Emotes : ${r.erreur}`);
  }).catch(e => console.log('🎨 Emotes : erreur de synchronisation —', e.message));
  // ─── Statut du bot : UNIQUEMENT l'activité « Regarde » ───
  // (un bot ne peut afficher qu'une seule activité ; le statut personnalisé
  //  « bulle » a été retiré volontairement — c'est le « Regarde » qui est gardé)
  const TEXTE_ACTIVITE = 'vos tickets · réponse 24h/24 🎫';
  const appliquerStatut = () => {
    try {
      readyClient.user.setPresence({
        status: 'online',
        activities: [{ name: TEXTE_ACTIVITE, type: ActivityType.Watching }],
      });
      console.log(`Statut : Regarde ${TEXTE_ACTIVITE}`);
    } catch (erreur) {
      readyClient.user.setActivity(TEXTE_ACTIVITE, { type: ActivityType.Watching });
      console.error('Statut reapplique autrement :', erreur.message);
    }
  };
  appliquerStatut();
  // Discord peut perdre la presence apres une reconnexion : on la reapplique
  setInterval(appliquerStatut, 10 * 60 * 1000);

  // ─── Sécurité : vérification des permissions du bot sur chaque serveur ───
  for (const guild of readyClient.guilds.cache.values()) {
    try {
      const manquantes = permissionsManquantes(guild.members.me);
      if (manquantes.length) {
        console.warn(`⚠️ ${guild.name} : permissions manquantes → ${manquantes.join(', ')}`);
      } else {
        console.log(`🔐 ${guild.name} : toutes les permissions nécessaires sont présentes`);
      }
    } catch (erreur) {
      console.error('Vérification des permissions :', erreur.message);
    }
  }

  // ─── Emojis maison : on les crée sur chaque serveur où le bot est présent ───
  for (const guild of readyClient.guilds.cache.values()) {
    try {
      const resultat = await emojis.installerSiBesoin(guild);
      if (resultat.erreur) console.log(`😀 ${guild.name} : ${resultat.erreur}`);
    } catch (erreur) {
      console.error(`Emojis (${guild.name}) :`, erreur.message);
    }
  }

  // (réessai par serveur supprimé : les emotes sont des emojis d'application,
  //  synchronisés globalement — voir emojis.synchroniserApplication)

  // ─── Vérification automatique au démarrage ───
  // Uniquement sur les serveurs où les tickets sont DÉJÀ configurés : le bot
  // ne crée jamais de catégorie ou de salon sur un serveur où on ne lui a
  // rien demandé (c'était la cause des catégories « en trop »).
  for (const guild of readyClient.guilds.cache.values()) {
    try {
      const cfg = store.getGuild(guild.id);
      const configure = Boolean(
        cfg.categoryId || cfg.logChannelId || cfg.panelChannelId || cfg.panelSent || (cfg.types || []).length
      );
      if (!configure) continue;
      const infra = await ticket.preparerInfra(guild);
      const purge = await ticket.purgerTicketsFantomes(guild, { verifierAcces: true });
      // Les cartes des tickets déjà ouverts prennent la nouvelle disposition
      const cartes = await ticket.rafraichirCartesTickets(guild);
      // Un seul panneau par serveur : les doublons laissés par les anciennes
      // versions sont effacés (uniquement des messages du bot).
      const panneaux = await ticket.nettoyerPanneauxGuild(guild).catch(() => ({ supprimes: 0 }));
      console.log(
        `🛠️ ${guild.name} : ${infra.recrees.length ? 'réparé (' + infra.recrees.join(', ') + ')' : 'infrastructure OK'}` +
        ` · ${purge.purges} ticket(s) fantôme(s) supprimé(s)` +
        ` · ${cartes.misAJour} carte(s) de ticket mise(s) à jour` +
        ` · ${panneaux.supprimes} panneau(x) en double supprimé(s)`
      );
    } catch (erreur) {
      console.error(`⚠️ Vérification de ${guild.name} impossible :`, erreur.message);
    }
  }

  // ─── Nettoyage périodique (toutes les 30 minutes) ───
  setInterval(async () => {
    for (const guild of readyClient.guilds.cache.values()) {
      try {
        const cfg = store.getGuild(guild.id);
        if (!cfg.panelSent && !(cfg.types || []).length) continue;
        await ticket.purgerTicketsFantomes(guild, { verifierAcces: true });
      } catch { /* on réessaiera au prochain passage */ }
    }
  }, 30 * 60 * 1000);
});

// ─── Salon / catégorie supprimé → réparation automatique ───
// (exemple vécu : le salon de logs supprimé laissait une configuration morte)
// ─── Le bot arrive sur un nouveau serveur : on installe les emojis maison ───
client.on(Events.GuildCreate, async guild => {
  try {
    await emojis.installer(guild);
    ticket.preparerInfra(guild).catch(() => null);
  } catch (erreur) {
    console.error(`Emojis (${guild.name}) :`, erreur.message);
  }
});

client.on(Events.ChannelDelete, async channel => {
  try {
    const guild = channel.guild;
    if (!guild) return;
    const cfg = store.getGuild(guild.id);
    const concerne = [cfg.logChannelId, cfg.panelChannelId, cfg.categoryId].filter(Boolean).includes(channel.id);
    if (!concerne) return;
    const infra = await ticket.preparerInfra(guild);
    console.log(`🛠️ Salon supprimé détecté sur ${guild.name} → ${infra.recrees.join(', ') || 'vérifié'}`);
  } catch (erreur) {
    console.error('Réparation après suppression impossible :', erreur.message);
  }
});

// ─── Toutes les interactions : commandes, boutons, formulaires ───
// ─── Le serveur ajoute/retire un emoji : on met le cache à jour ───
const majEmojis = guild => { try { emojis.rafraichir(guild); } catch { /* ignoré */ } };
client.on(Events.GuildEmojiCreate, guild => {
  majEmojis(guild);
  completerEmojis(guild, 3000);
});

// ─── Une place vient de se libérer sur le serveur : on ajoute aussitôt les
// emojis One Assist qui n'avaient pas pu être créés (le serveur était plein).
client.on(Events.GuildEmojiDelete, guild => {
  majEmojis(guild);
  completerEmojis(guild, 3000);
});

// Filet de sécurité : le serveur peut aussi gagner des places autrement
// (boost, suppression groupée) → on revérifie régulièrement.
client.once(Events.ClientReady, readyClient => {
  // Les emotes sont désormais des emojis d'application (globaux) : plus besoin
  // de les copier dans chaque serveur. On ne relance donc plus la boucle
  // d'installation par serveur (elle consommait les 50 emplacements du serveur).
  setInterval(() => {
    const etatEmotes = emojis.etat();
    if (readyClient.application && (etatEmotes.manquants.length || etatEmotes.manquantsGrands.length)) {
      emojis.synchroniserApplication(readyClient).catch(() => {});
    }
  }, 30 * 60 * 1000);
});

// ─── Complète les emojis manquants d'un serveur (dès qu'une place est libre) ───
const enCours = new Set();
function completerEmojis(guild, delai = 0, silencieux = false) {
  // Compatibilité : la bibliothèque est globale (emojis d'application).
  if (!client.application) return;
  setTimeout(() => {
    emojis.synchroniserApplication(client, { silencieux }).catch(() => {});
  }, delai);
}

// ─── Anti-flood : empêche de matraquer les boutons / menus / formulaires ───
const DERNIERE_ACTION = new Map();
setInterval(() => {
  const limite = Date.now() - 5 * 60 * 1000;
  for (const [k, v] of DERNIERE_ACTION) if (v < limite) DERNIERE_ACTION.delete(k);
}, 5 * 60 * 1000);

client.on(Events.InteractionCreate, async interaction => {
  try {
    // Filet global : tous les chemins (tickets, assistants, commandes slash,
    // erreurs/anti-flood) passent par la normalisation Discord des composants.
    // Ainsi aucun placeholder ne peut afficher un littéral « <a:...:ID> ».
    emojis.maillerSorties(interaction);
    // ─── Sécurité : on ignore ce qui vient d'un autre bot ───
    if (interaction.user && interaction.user.bot) return;

    // ─── Sécurité : tout se passe sur un serveur, jamais en MP ───
    if (!interaction.guild) {
      return repondre(interaction, {
        couleur: 'erreur',
        texte: 'Ce système de tickets fonctionne uniquement sur un serveur, pas en MP.',
      });
    }

    // ─── Anti-flood : 700 ms minimum entre deux actions du même membre ───
    const cleFlux = `${interaction.user.id}:${interaction.channelId || 'global'}`;
    const avant = DERNIERE_ACTION.get(cleFlux) || 0;
    if (Date.now() - avant < 700) {
      return repondre(interaction, {
        couleur: 'attention',
        texte: 'Doucement 🙂 Tu cliques un peu vite — réessaie dans un instant.',
      });
    }
    DERNIERE_ACTION.set(cleFlux, Date.now());

    // ─── FILET DE SÉCURITÉ : Discord ferme la porte au bout de 3 secondes ───
    // Si le traitement dépasse 2,2 s (Render gratuit, création de salon,
    // permissions...), on accuse réception automatiquement. Le vrai message
    // suivra via editReply : le membre ne voit donc JAMAIS
    // « L'application n'a pas répondu à temps ».
    const stopFilet = poserFilet(interaction);

    try {
      if (interaction.isButton()) await ticket.handleButton(interaction);
      else if (interaction.isAnySelectMenu()) await ticket.handleSelectMenu(interaction);
      else if (interaction.isModalSubmit()) await ticket.handleModal(interaction);
      else if (interaction.isChatInputCommand()) {
        const command = client.commands.get(interaction.commandName);
        if (command) await command.execute(interaction);
      } else {
        return;
      }
    } finally {
      stopFilet();
    }
    // ─── Sécurité : TOUTE interaction DOIT recevoir une réponse ───
    // (commande, bouton, menu ou formulaire : évite « l'application ne répond pas »)
    if (!interaction.replied && !interaction.deferred) {
      await repondre(interaction, { couleur: 'attention', texte: 'Cette commande n\'a rien à afficher.' });
    }
  } catch (error) {
    console.error('Erreur :', error);
    const code = error && error.code;
    let texte = '❌ Une erreur est survenue.';
    if (code === 50001 || code === 50013) {
      texte = '❌ Il me manque des permissions pour faire ça. Place mon rôle tout en haut de la liste des rôles du serveur (Paramètres du serveur → Rôles), puis réessaie.';
    }
    await repondre(interaction, { couleur: 'erreur', titre: 'Une erreur est survenue', texte });
  }
});

// ─── Mini site web : page d'invitation (comme DraftBot) + santé ───
const port = process.env.PORT || 3000;
const LIEN_INVITATION =
  'https://discord.com/oauth2/authorize?client_id=' +
  (process.env.CLIENT_ID || '1528495720158593074') +
  '&scope=bot+applications.commands&permissions=8';
const banniereSite = genererBanniere('SUPPORT FRENCH VOICE');

const PAGE_ACCUEIL = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>One Assist — Bot Tickets pour Discord</title>
</head>
<body style="margin:0;background:#0d1426;font-family:Segoe UI,Helvetica,Arial,sans-serif;color:#f2f4f6;">
<div style="max-width:640px;margin:0 auto;padding:28px 18px 40px;">
  <img src="/banniere.png" alt="One Assist" style="width:100%;border-radius:10px;border:1px solid #7a2430;display:block;">
  <h1 style="font-size:26px;margin:22px 0 6px;">One Assist</h1>
  <p style="color:#9aa7b8;margin:0 0 20px;font-size:15px;">Le bot de tickets professionnel, entièrement en français, pour votre serveur Discord.</p>
  <ul style="color:#c6cfda;font-size:15px;line-height:1.9;margin:0 0 26px;padding-left:22px;">
    <li>🎫 Tickets privés avec raison obligatoire à l'ouverture et à la fermeture</li>
    <li>📋 Panneau avec menu déroulant par type de demande</li>
    <li>📜 Transcription complète + rapport dans un salon de logs</li>
    <li>️ Installation automatique en 2 minutes avec /setup</li>
    <li>🔒 Hébergé 24h/24, 7j/7 — gratuit, sans carte bancaire</li>
  </ul>
  <a href="${LIEN_INVITATION}" style="display:block;background:#b2303d;color:#fff;text-align:center;text-decoration:none;font-weight:700;font-size:17px;padding:16px 10px;border-radius:10px;">🎫 Ajouter à Discord</a>
  <p style="color:#7d8899;font-size:13px;text-align:center;margin:14px 0 0;">Discord s'ouvre : choisissez votre serveur → Continuer → Autoriser. C'est tout.</p>
  <p style="color:#5f6b7c;font-size:12px;text-align:center;margin:30px 0 0;">🟢 Statut : en ligne • Système de tickets v2</p>
</div>
</body>
</html>`;

// ─── Compteur de visites : permet de PROUVER qu'UptimeRobot passe bien ───
// On garde la trace des 8 dernières visites (qui + quand + quel chemin).
const VISITES = { uptimerobot: 0, dernierUptimeRobot: 'jamais', autres: 0, journal: [] };
function noterVisite(req, url) {
  const ua = String(req.headers['user-agent'] || '(sans nom)');
  const estRobot = /uptimerobot|uptime-robot/i.test(ua);
  if (estRobot) {
    VISITES.uptimerobot += 1;
    VISITES.dernierUptimeRobot = `${new Date().toLocaleTimeString('fr-FR')} (${url})`;
  } else {
    VISITES.autres += 1;
  }
  VISITES.journal.unshift(`${new Date().toLocaleTimeString('fr-FR')} · ${estRobot ? '🤖 UptimeRobot' : '👤 ' + ua.slice(0, 22)} · ${url}`);
  VISITES.journal = VISITES.journal.slice(0, 8);
}

// ─── Diagnostic /health : isolé dans une fonction, avec trouvailles protégées ───
function repondreSante(res) {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  const morceaux = [`Bot Discord en ligne · ${VERSION}`];
  try {
    const connecte = client.isReady() ? 'oui' : 'NON';
    const ping = client.ws && client.ws.ping >= 0 ? `${client.ws.ping} ms` : 'n/a';
    const serveurs = client.isReady() ? client.guilds.cache.size : 0;
    morceaux.push(`gateway=${connecte} · ping=${ping} · serveurs=${serveurs}`);
    morceaux.push(`uptime=${Math.round(process.uptime() / 60)} min · statut=${client.user ? client.presence?.status || 'online' : 'non connecté'}`);
    if (!client.isReady()) {
      const dans = etatConnexion.prochaineTentative ? Math.max(0, Math.round((etatConnexion.prochaineTentative - Date.now()) / 1000)) : null;
      morceaux.push(
        `connexion : tentative n°${etatConnexion.tentatives}` +
        (dans !== null ? ` · prochaine dans ${dans} s` : '') +
        (etatConnexion.derniereErreur ? ` · derniere erreur : ${etatConnexion.derniereErreur}` : '')
      );
    }
    const mo = process.memoryUsage();
    morceaux.push(`memoire=${Math.round(mo.rss / 1048576)} Mo (tas ${Math.round(mo.heapUsed / 1048576)} Mo) · journal=${JOURNAL.length} ligne(s)`);
    const etatEmotes = emojis.etat();
    morceaux.push(`emotes-agrandies=${etatEmotes.grandesPresentes}/${etatEmotes.grandesTotal}`);
    morceaux.push(`ip-sortie=${ipSortie}`);
    morceaux.push(`auto-appel=${DERNIER_AUTO_APPEL}`);
    morceaux.push(`uptimerobot=${VISITES.uptimerobot} visite(s) · dernier : ${VISITES.dernierUptimeRobot}`);
    morceaux.push(`autres-visites=${VISITES.autres}`);
    morceaux.push(`dernieres-visites :\n${VISITES.journal.length ? VISITES.journal.join('\n') : '(aucune)'}`);
    if (client.isReady() && client.guilds.cache.size) {
      const serveursInfo = [...client.guilds.cache.values()].map(g => {
        let emojisInfo = '?';
        let permsInfo = '?';
        try {
          const e = emojis.etat(g);
          emojisInfo = `${e.presents}/${e.total}${e.manquants.length ? ' (manque ' + e.manquants.length + ')' : ''}`;
        } catch (err) { emojisInfo = 'n/a'; }
        try {
          const m = permissionsManquantes(g.members.me);
          permsInfo = m.length ? 'MANQUE ' + m.join(',') : 'OK';
        } catch (err) { permsInfo = 'n/a'; }
        return `${g.name} emojis ${emojisInfo} · perms ${permsInfo}`;
      });
      morceaux.push(`serveurs : ${serveursInfo.join(' · ')}`);
    }
  } catch (erreur) {
    morceaux.push(`(diagnostic partiel : ${erreur.message})`);
  }
  return res.end(morceaux.join('\n'));
}

http
  .createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    noterVisite(req, url);
    if (url === '/health') {
      try {
        return repondreSante(res);
      } catch (erreur) {
        // Filet de sécurité : une erreur ici ne doit jamais arrêter le bot
        console.error('/health en erreur :', erreur.message);
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end(`Bot Discord en ligne · ${VERSION}\n(diagnostic indisponible : ${erreur.message})`);
      }
    }
    if (url === '/diagnostic') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(`--- Diagnostic ${VERSION} ---\n${JOURNAL.join('\n') || '(vide)'}`);
    }
    // Recharge la table des emojis d'application (utile après une refonte des
    // fichiers d'emotes, sans redémarrer le bot). Lecture seule vers Discord.
    if (url === '/emotes/recharger') {
      emojis
        .chargerApplication(client)
        .then(map => {
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(`Emojis d'application rechargés : ${map.size}`);
        })
        .catch(erreur => {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('erreur : ' + erreur.message);
        });
      return;
    }
    if (url === '/banniere.png') {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' });
      return res.end(banniereSite);
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(PAGE_ACCUEIL);
  })
  .listen(port, () => console.log(`🌐 Serveur web démarré sur le port ${port} (page d'invitation + santé)`));

// ─── Sécurité : le bot ne plante pas sur une erreur isolée ───
process.on('unhandledRejection', error => {
  console.error('Erreur non gérée :', error);
});
// Une exception isolée ne doit jamais arrêter le bot (protection anti-crash)
process.on('uncaughtException', error => {
  console.error('Exception non attrapée (le bot continue) :', error);
});

// ─── Arrêt propre du bot ───
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.log('👋 Arrêt du bot...');
    client.destroy();
    process.exit(0);
  });
}

// ─── Maintien en éveil (Render gratuit endort le service après 15 min sans
// visite, ce qui déconnecte le bot). On s'appelle soi-même via l'URL publique
// toutes les 10 minutes : le service reste réveillé 24h/24, même si le
// surveillant externe (UptimeRobot) est en pause.
let DERNIER_AUTO_APPEL = 'jamais';

function maintenirEveille() {
  const base = (process.env.RENDER_EXTERNAL_URL || 'https://bot-ticket-wq1h.onrender.com')
    .trim()
    .replace(/\/$/, '');
  const appeler = () => {
    const req = https.get(`${base}/health`, r => {
      r.resume();
      DERNIER_AUTO_APPEL = `${r.statusCode} à ${new Date().toLocaleTimeString('fr-FR')}`;
      console.log(`⏰ Maintien en éveil : ${r.statusCode} (${new Date().toLocaleTimeString('fr-FR')})`);
    });
    req.on('error', e => console.log('⏰ Maintien en éveil : erreur', e.message));
    req.setTimeout(20000, () => req.destroy());
  };
  setTimeout(appeler, 30000);
  setInterval(appeler, 10 * 60 * 1000);
  console.log(`ℹ️ Maintien en éveil actif sur ${base} (toutes les 10 min)`);
}

// ─── Diagnostic réseau au démarrage (pour voir dans les logs de l'hébergeur) ───
const https = require('https');
const net = require('net');

function diagReseau() {
  const t0 = Date.now();

  const req = https.get('https://discord.com/api/v10/gateway', r => {
    let b = '';
    r.on('data', c => (b += c));
    r.on('end', () => console.log(`🩺 REST discord.com → ${r.statusCode} ${b.slice(0, 70)} (${Date.now() - t0} ms)`));
  });
  req.on('error', e => console.log('🩺 REST discord.com → ERREUR :', e.message));
  req.setTimeout(15000, () => { console.log('🩺 REST discord.com → TIMEOUT 15 s'); req.destroy(); });

  const s = net.connect({ host: 'gateway.discord.gg', port: 443 });
  s.on('connect', () => { console.log(`🩺 TCP gateway.discord.gg:443 → OK (${Date.now() - t0} ms)`); s.destroy(); });
  s.on('error', e => console.log('🩺 TCP gateway.discord.gg:443 → ERREUR :', e.message));
  s.setTimeout(15000, () => { console.log('🩺 TCP gateway.discord.gg:443 → TIMEOUT 15 s'); s.destroy(); });
}

// ─── IP de sortie du serveur (sert à vérifier qu'un redémarrage change bien l'IP) ───
let ipSortie = 'inconnue';

function detecterIp() {
  return new Promise(resoudre => {
    const req = https.get('https://api.ipify.org', r => {
      let b = '';
      r.on('data', c => (b += c));
      r.on('end', () => {
        ipSortie = String(b).trim().slice(0, 45) || 'inconnue';
        console.log(`🌍 IP de sortie : ${ipSortie}`);
        resoudre(ipSortie);
      });
    });
    req.on('error', () => resoudre(ipSortie));
    req.setTimeout(8000, () => { req.destroy(); resoudre(ipSortie); });
  });
}

// ─── Connexion à Discord avec reprise calme ───
// Objectif : ne JAMAIS marteler Discord. Chaque échec espace la tentative
// suivante (10 s, 20 s, 40 s… jusqu'à 5 min) et le processus reste en vie.
let tentativesConnexion = 0;
let repriseEnCours = false;
let tentativeEnCours = false;
let generation = 0; // empêche deux tentatives simultanées
let derniereErreurConnexion = null;
const etatConnexion = { tentatives: 0, derniereErreur: null, prochaineTentative: null };

function delaiReprise() {
  // 30 s, 60 s, 120 s, 240 s… puis 10 min maximum : on ne martèle JAMAIS Discord.
  return Math.min(30000 * Math.pow(2, Math.max(0, tentativesConnexion - 1)), 600000);
}

/**
 * Tente de connecter le bot. Ne reste JAMAIS bloqué :
 *  - succès  → on remet les compteurs à zéro ;
 *  - échec   → on détruit proprement le client et on réessaie plus tard.
 * On attend `Events.ClientReady` (et non la fin de login()) : une connexion
 * lente mais réussie n'est ainsi jamais interrompue.
 */
function connecter() {
  repriseEnCours = false;
  tentativeEnCours = true;
  const maGeneration = ++generation;
  let regle = false;
  let minuteur = null;

  const terminer = (reussi, message) => {
    if (regle) return;
    regle = true;
    tentativeEnCours = false;
    if (maGeneration !== generation) return; // une tentative plus récente a pris la main
    clearTimeout(minuteur);
    try { client.removeListener(Events.ClientReady, surPret); } catch { /* rien */ }

    if (reussi) {
      tentativesConnexion = 0;
      etatConnexion.tentatives = 0;
      etatConnexion.derniereErreur = null;
      etatConnexion.prochaineTentative = null;
      derniereErreurConnexion = null;
      return;
    }

    const texte = String(message || 'inconnu').slice(0, 160);
    derniereErreurConnexion = texte;
    etatConnexion.derniereErreur = texte;
    if (/invalid token|tokeninvalid|An invalid token/i.test(texte)) {
      console.error('❌ Le token du bot est refusé. Vérifie la variable DISCORD_TOKEN sur Render.');
      process.exit(1);
    }
    if (/1015|rate limit|429/i.test(texte)) {
      console.error("⏳ Discord limite temporairement l'adresse du serveur (erreur 1015/429) : c'est passager.");
    }
    try { client.destroy(); } catch { /* déjà arrêté */ }
    tentativesConnexion++;
    etatConnexion.tentatives = tentativesConnexion;
    const attente = delaiReprise();
    etatConnexion.prochaineTentative = Date.now() + attente;
    console.error(`❌ Connexion Discord impossible (${texte}). Nouvelle tentative dans ${Math.round(attente / 1000)} s…`);
    setTimeout(() => connecter(), attente);
  };

  const surPret = () => terminer(true);

  client.once(Events.ClientReady, surPret);
  minuteur = setTimeout(() => terminer(false, "délai de connexion dépassé (2 min)"), 120000);

  try {
    const p = client.login(token);
    if (p && p.catch) p.catch(erreur => terminer(false, erreur && erreur.message ? erreur.message : erreur));
  } catch (erreur) {
    terminer(false, erreur && erreur.message ? erreur.message : erreur);
  }
}

function reessayerConnexion(pourquoi) {
  if (repriseEnCours || tentativeEnCours) return; // une tentative est déjà en cours
  repriseEnCours = true;
  tentativesConnexion++;
  etatConnexion.tentatives = tentativesConnexion;
  const attente = delaiReprise();
  etatConnexion.prochaineTentative = Date.now() + attente;
  console.error(`🔄 Reprise de la connexion (${pourquoi}) dans ${Math.round(attente / 1000)} s…`);
  try { client.destroy(); } catch { /* déjà arrêté */ }
  setTimeout(() => connecter(), attente);
}

// ─── Connexion à Discord (après chargement des données) ───
store
  .initAsync()
  .then(() => {
    console.log('🔑 Connexion à Discord en cours...');
    detecterIp();
    diagReseau();
    maintenirEveille();

    // Filet de sécurité : si le bot n'est pas connecté après 60 s, on RÉESSAIE
    // proprement avec un délai qui grandit (30 s, 60 s, 120 s… jusqu'à 10 min).
    // ⚠️ On ne redémarre plus le processus : c'était la cause des boucles de
    // redémarrage qui aggravaient les limites Discord (erreur 1015).
    const watchdog = setTimeout(() => {
      if (client.isReady()) return;
      console.error('⏱️ Connexion à Discord impossible après 60 s → nouvelle tentative calme...');
      reessayerConnexion('délai de 60 s');
    }, 60000);
    client.once(Events.ClientReady, () => clearTimeout(watchdog));

// ─── Surveillance : si la connexion Discord est perdue (déconnexion non
// récupérée), on redémarre le processus : l'hébergeur relance automatiquement.
let dernierReady = Date.now();
client.on(Events.ShardDisconnect, evenement => {
  // Le code de fermeture est LA clé du diagnostic :
  // 4004 = token refusé · 4014 = intents refusés · 1000/1006 = coupure réseau.
  console.error(
    `⚠️ Connexion Discord perdue (code ${evenement?.code ?? '?'} ${evenement?.reason || ''} · propre=${evenement?.wasClean ?? '?'}) — reconnexion en cours...`
  );
});
client.on(Events.ShardReconnecting, id => console.log(`🔄 Reconnexion à Discord (shard ${id})...`));
client.on(Events.ShardError, (erreur, id) => console.error(`❌ Erreur gateway (shard ${id}) : ${erreur?.message || erreur}`));
client.on(Events.ShardResume, () => {
  dernierReady = Date.now();
  console.log('🔁 Connexion Discord rétablie');
});
client.on(Events.Error, e => console.error('❌ Erreur du client Discord :', e.message));
setInterval(() => {
  if (client.isReady()) {
    dernierReady = Date.now();
    return;
  }
  if (Date.now() - dernierReady > 180000) {
    console.error('⏱️ Bot déconnecté depuis plus de 3 min → tentative de reconnexion calme...');
    reessayerConnexion('déconnecté depuis 3 min');
  }
}, 60000);

    return connecter();
  })
  .catch(error => {
    console.error("Erreur d'initialisation :", error);
    process.exit(1);
  });
