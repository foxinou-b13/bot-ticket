/**
 * utils/emojis.js — bibliothèque d'emotes « One Assist » v2 (180 emotes).
 *
 * CE QUI CHANGE PAR RAPPORT À L'ANCIENNE VERSION
 * ──────────────────────────────────────────────
 * Avant : les 50 emojis étaient copiés DANS chaque serveur (50 emplacements
 *         pris sur les 50 disponibles → impossible chez la plupart des serveurs).
 * Maintenant : les emotes sont des **emojis d'application** Discord
 *         (POST /applications/{id}/emojis). Un bot peut en posséder jusqu'à
 *         2000, elles fonctionnent dans TOUS les serveurs où il est présent,
 *         sans permission supplémentaire et sans que les membres aient Nitro.
 *
 * 3 niveaux de repli, dans cet ordre :
 *   1. emoji d'application (partout, automatique)
 *   2. emoji créé dans le serveur (si l'app emoji manque mais le serveur l'a)
 *   3. emoji classique (le texte d'origine) — jamais de case vide
 */
const fs = require('node:fs');
const path = require('node:path');

const DOSSIER_EMOTES = path.join(__dirname, '..', 'assets', 'emotes');
const FICHIER_CATALOGUE = path.join(DOSSIER_EMOTES, 'catalogue.json');
const DOSSIER_ANCIENS = path.join(__dirname, '..', 'assets', 'emojis');

// ─── Catalogue ───
let catalogue = { emotes: [], categories: [] };
try {
  catalogue = JSON.parse(fs.readFileSync(FICHIER_CATALOGUE, 'utf8'));
} catch (erreur) {
  console.error('⚠️ Catalogue d\'emotes illisible :', erreur.message);
}

const PAR_CLE = new Map(catalogue.emotes.map(e => [e.cle, e]));
const CATEGORIES = catalogue.categories;
const NOMS = catalogue.emotes.map(e => e.cle);
const SECOURS = Object.fromEntries(catalogue.emotes.map(e => [e.cle, e.secours]));

/** Anciennes clés (v1) → nouvelle clé : rien ne casse dans le code existant. */
const ANCIENNES = {
  // Les anciennes clés pointaient vers des PNG statiques (oa_ticket_*, oa_comu_*), dessin
  // cerclé de marges : rendu à ~15 px au lieu de 22, dans un style différent des
  // gifs « ea_ ». Elles sont re-pointées vers l'animé équivalent dès qu'un
  // équivalent exact existe — One Assist n'affiche plus qu'un seul jeu d'emotes,
  // toutes au même gabarit (clefs sans équivalent : oa_* conservés, recadrés).
  oa_billet: 'ea_ticket',
  oa_ouvrir: 'ea_ticket',
  oa_fermer: 'ea_lock',
  oa_pris: 'ea_headset',
  oa_attente: 'ea_hourglass',
  oa_heure: 'ea_clock',
  oa_chrono: 'ea_stopwatch',
  oa_calendrier: 'ea_calendar',
  oa_membre: 'ea_user',
  oa_ajouter: 'ea_user_add',
  oa_retirer: 'ea_user_remove',
  oa_plus: 'ea_plus',
  oa_moins: 'ea_minus',
  oa_valide: 'ea_check',
  oa_refuse: 'ea_cross',
  oa_renommer: 'ea_pencil',
  oa_staff: 'ea_shield',
  oa_support: 'ea_chat',
  oa_loupe: 'ea_search',
  oa_achat: 'ea_cart',
  oa_paiement: 'ea_wallet',
  oa_euro: 'ea_coin',
  oa_lien: 'ea_link',
  oa_question: 'ea_question',
  oa_alerte: 'ea_warning',
  oa_info: 'ea_info',
  oa_note: 'ea_doc',
  oa_pouls: 'ea_chart',
  oa_engrenage: 'ea_gear',
  oa_megaphone: 'ea_megaphone',
  oa_coeur: 'ea_heart',
  oa_etoile: 'ea_star',
  oa_archive: 'ea_folder',
  oa_dossier: 'ea_folder',
  oa_document: 'ea_doc',
  oa_bouclier: 'ea_shield',
  oa_eclair: 'ea_bolt',
  oa_fusee: 'ea_rocket',
  oa_horloge24: 'ea_clock',
  oa_badge: 'ea_id_card',
  oa_trophee: 'ea_trophy',
  oa_panier: 'ea_cart',
  oa_discussion: 'ea_chat',
  oa_envoi: 'ea_mail',
  oa_micro: 'ea_mic',
  oa_ampoule: 'ea_lightbulb',
  oa_epingle: 'ea_tag',
  oa_entree: 'ea_door_in',
  oa_pouce: 'ea_thumbsup',
  oa_drapeau: 'ea_flag',
};

// Les variantes agrandies ont de nouveaux IDs, sans supprimer les anciennes :
// ainsi les messages déjà publiés (notamment les DM) restent lisibles.
const SUFFIXE_GRAND = '_g128';
const CLES_GRANDES = NOMS.filter(n => n.startsWith('ea_'));
function nomGrand(cle) { return `${cle}${SUFFIXE_GRAND}`; }
function cleDe(nom) {
  if (!nom) return null;
  if (PAR_CLE.has(nom)) return nom;
  if (nom.endsWith(SUFFIXE_GRAND)) {
    const base = nom.slice(0, -SUFFIXE_GRAND.length);
    if (base.startsWith('ea_') && PAR_CLE.has(base)) return base;
  }
  if (ANCIENNES[nom] && PAR_CLE.has(ANCIENNES[nom])) return ANCIENNES[nom];
  return null;
}

// Pendant la création progressive, garde l'ancienne version en repli.
function applicationPour(cle) {
  const nom = cle && cle.startsWith('ea_') && appEmojis.has(nomGrand(cle)) ? nomGrand(cle) : cle;
  const emoji = appEmojis.get(nom);
  return emoji ? { nom, ...emoji } : null;
}

// ─── REMPLACEMENT AUTO : émoji standard → gif « ea_ » de la bibliothèque ───
// One Assist écrivait ses ❌ ✅ ⚠️ 🎫 en émojis Unicode classiques. Dès qu'un
// équivalent « ea_ » existe et qu'il est créé comme emoji d'application, ces
// symboles sont remplacés à la volée dans TOUT le texte rendu (cartes v2,
// embeds, boutons, options de menus) — sans toucher aux 500 lignes de code.
// Si l'emoji d'app n'existe pas encore (premier démarrage, sync en cours),
// le texte d'origine passe tel quel : jamais de trou ni de texte cassé.
const REMPLACEMENTS = {
  '❌': 'ea_cross', '✅': 'ea_check', '🎫': 'ea_ticket', '⚠️': 'ea_warning',
  '🔒': 'ea_lock', '🔓': 'ea_unlock', '🔐': 'ea_lock',
  '📁': 'ea_folder', '📂': 'ea_folder', '➕': 'ea_plus', '➖': 'ea_minus',
  '⏳': 'ea_hourglass', '⌛': 'ea_hourglass', '✏️': 'ea_pencil', '📝': 'ea_doc',
  '📜': 'ea_doc', '📋': 'ea_clipboard', '🗑️': 'ea_trash', '🛠️': 'ea_hammer',
  '📬': 'ea_mail', '🛡️': 'ea_shield', '⬅️': 'ea_arrow_left', '↩️': 'ea_arrow_left',
  '➡️': 'ea_arrow_right', '◀️': 'ea_first', '▶️': 'ea_play', '🔎': 'ea_search',
  '🔵': 'ea_dot_blue', '🟢': 'ea_dot_green', '⚪': 'ea_dot_gray', '🔴': 'ea_dot_red',
  '💡': 'ea_lightbulb', '🔄': 'ea_refresh', '🔁': 'ea_loop', '⚙️': 'ea_gear',
  '🎛️': 'ea_gear', '🚫': 'ea_ban', '⛔': 'ea_ban', '🌍': 'ea_globe', '🌐': 'ea_globe',
  '⏰': 'ea_clock', '🕒': 'ea_clock', '⏱️': 'ea_stopwatch', 'ℹ️': 'ea_info',
  '🩺': 'ea_info', '🔔': 'ea_bell', '✨': 'ea_star', '🤖': 'ea_robot', '👤': 'ea_user',
  '👮': 'ea_user', '🏠': 'ea_home', '👑': 'ea_crown', '💰': 'ea_wallet', '💬': 'ea_chat',
  '👥': 'ea_users', '🧹': 'ea_trash', '🧩': 'ea_toggle_on', '🔘': 'ea_toggle_on',
  '🔹': 'ea_dot_blue', '📦': 'ea_ticket', '🔢': 'ea_hashtag', '🎨': 'ea_pencil',
  // Compléments 2026-11-09 : repérés dans les panneaux, les journaux et les menus
  // réellement publiés (scan des messages live), et uniquement quand le gif dit la
  // MÊME chose — 🤝 🍀  restent en unicode faute d'équivalent exact dans la boîte.
  '❓': 'ea_question', '❔': 'ea_question', '❤️': 'ea_heart', '🏷️': 'ea_tag',
  '📌': 'ea_tag', '🐛': 'ea_bug', '📨': 'ea_mail', '📩': 'ea_mail', '📔': 'ea_book',
  '📕': 'ea_book', '🚨': 'ea_warning',
  '🔇': 'ea_mute', '🔊': 'ea_volume', '🎤': 'ea_mic', '⏸️': 'ea_pause', '🏁': 'ea_flag',
};
// Pile de paires [symbole, clé] : variantes avec/without U+FE0F, les plus
// longues d'abord pour ne jamais laisser un ORNEMENT de variante orphelin.
const PILE_REMPLACEMENTS = (() => {
  const piles = [];
  for (const [symbole, cle] of Object.entries(REMPLACEMENTS)) {
    piles.push([symbole, cle]);
    if (symbole.endsWith('\uFE0F')) piles.push([symbole.slice(0, -1), cle]);
  }
  return piles.sort((a, b) => b[0].length - a[0].length);
})();

/**
 * Balises cassées du type « :ea_ticket: » (chevron et id avalés par une précédente
 * réécriture, ou collés tels quels par un admin) : sans correction, Discord
 * affiche le texte brut au milieu de la phrase. On ne touche que les noms qui
 * existent réellement dans la bibliothèque, donc jamais une heure (« 12:30 »)
 * ni un markdown.
 */
const ORPHELIN = /(?<![<a]):([a-z][a-z0-9_]{2,39}):(?!\d)/g;
function reparerOrphelins(texte) {
  return texte.replace(ORPHELIN, (brut, nom) => {
    // le nom peut être une ancienne clé (oa_membre) : on passe par la table
    // d'alias pour retrouver l'emote réellement vivante.
    const cle = cleDe(nom);
    const a = applicationPour(cle || nom);
    return a ? texteEmoji(a.nom, a.id, a.anime) : brut;
  });
}

/** Un émoji remplacé laisse parfois un sélecteur de variante orphelin (U+FE0F). */
function sansVarianteOrpheline(texte) {
  return texte.replace(/(^|[^\p{Extended_Pictographic}])\uFE0F/gu, '$1');
}

/** Remplace les émojis standard connus par leur gif « ea_ » équivalent. */
function habiller(texte) {
  if (!texte || typeof texte !== 'string' || appEmojis.size === 0) return texte;
  let out = texte;
  if (PILE_REMPLACEMENTS.some(([s]) => out.includes(s))) {
    for (const [symbole, cle] of PILE_REMPLACEMENTS) {
      if (!out.includes(symbole)) continue;
      const a = applicationPour(cle);
      if (!a) continue;
      out = out.split(symbole).join(texteEmoji(a.nom, a.id, a.anime));
    }
  }
  if (out.includes(':')) {
    // Ne remplace que les anciens IDs réellement détenus par l'application,
    // jamais un emoji de serveur homonyme choisi par un administrateur.
    out = out.replace(/<a?:([a-z0-9_]+):(\d+)>/gi, (brut, nom, id) => {
      const ancien = appEmojis.get(nom);
      const cle = cleDe(nom);
      const cible = cle && applicationPour(cle);
      return ancien && ancien.id === id && cible && cible.id !== id
        ? texteEmoji(cible.nom, cible.id, cible.anime) : brut;
    });
    out = reparerOrphelins(out);
  }
  if (out.includes('\uFE0F')) out = sansVarianteOrpheline(out);
  return out;
}

// ─── Filet unique : TOUT ce qui sort vers Discord est habillé ───
// Les builders sont déjà patchés, mais une partie des composants est écrite en
// objets JSON bruts (menus de l\'assistant, options des wizards) : elle passait
// à travers la maille. Ici, on habille le PAYLOAD complet à la sortie du
// router, quel que soit l\'ordre qui l\'a fabriqué.
// Les formulaires (modals) sont volontairement EXCLUS : Discord n\'y rend pas
// les emotes custom, un « <a:ea_x:123> » y resterait écrit en toutes lettres.
/**
 * Habille EN PLACE, sans rien reconstruire : les builders discord.js gardent
 * leur classe et leur mise en forme, seules les chaînes sont remplacées. (Une
 * reconstruction complète avait, au test, transformé les ActionRowBuilder en
 * coquilles « { data: … } » que l'API n'aurait pas su relire.)
 */
const CLES_TEXTE_INTERDITES = new Set([
  'custom_id', 'value', 'url', 'type', 'style', 'id', 'flags', 'allowed_mentions',
  'min_values', 'max_values', 'minLength', 'maxLength', 'required', 'disabled',
  'ephemeral', 'withResponse', 'files', 'attachments', 'color',
]);

/** Nom de symbole → emote de la bibliothèque (variante avec/sans U+FE0F). */
function emotePourSymbole(nom) {
  if (!nom || typeof nom !== 'string') return null;
  const racine = nom.replace(/\uFE0F$/, '');
  const cible = REMPLACEMENTS[nom] || REMPLACEMENTS[racine + '\uFE0F'] || REMPLACEMENTS[racine];
  if (!cible) return null;
  const a = applicationPour(cible);
  return a ? { name: a.nom, id: a.id, animated: !!a.anime } : null;
}

/**
 * Bouton ou option de menu : le champ « emoji » attend un OBJET
 * ({ name, id }) — la chaîne « <a:nom:id> » y serait refusée par l'API. On
 * convertit donc le symbole en objet, qu'il ait été écrit en chaîne brute ou
 * déjà normalisé en objet par le builder.
 */
function emojiEnPlace(parent) {
  const v = parent.emoji;
  if (typeof v === 'string') {
    const neuf = detailsTagEmote(v) || emotePourSymbole(v);
    if (neuf) { try { parent.emoji = neuf; } catch { /* lecture seule */ } }
    return;
  }
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (!v.id) {
      const neuf = emotePourSymbole(v.name);
      if (neuf) { try { parent.emoji = neuf; } catch { /* lecture seule */ } }
    } else {
      const ancien = appEmojis.get(v.name);
      const cle = cleDe(v.name);
      const cible = cle && applicationPour(cle);
      if (ancien && ancien.id === v.id && cible && cible.id !== v.id) {
        try { parent.emoji = { name: cible.nom, id: cible.id, animated: !!cible.anime }; } catch { /* lecture seule */ }
      }
    }
  }
}

const TAG_EMOTE = /<a?:([a-z0-9_]+):(\d+)>/gi;

function detailsTagEmote(texte) {
  const m = /^\s*<a?:([a-z0-9_]+):(\d+)>/i.exec(String(texte || ''));
  if (!m) return null;
  const original = appEmojis.get(m[1]);
  const cle = cleDe(m[1]) || m[1];
  if (!original || original.id !== m[2]) return null;
  const a = applicationPour(cle);
  return a ? { name: a.nom, id: a.id, animated: !!a.anime } : null;
}

/** Retire les mentions d'emote des champs composant où Discord ne les rend pas. */
function texteSansMarkupEmote(texte) {
  return String(texte || '').replace(TAG_EMOTE, '').replace(/^[\t ]+/, '').replace(/[\t ]{2,}/g, ' ');
}

/** API de builder : icône de tête → champ emoji Discord; texte seul dans le label. */
function labelComposant(texte, builder) {
  const habille = habiller(texte);
  const emoji = detailsTagEmote(habille);
  if (emoji && builder && !builder.data?.emoji && typeof builder.setEmoji === 'function') {
    try { builder.setEmoji(emoji); } catch { /* valeur déjà configurée ou builder atypique */ }
  }
  return texteSansMarkupEmote(habille);
}

/** Placeholder / description sans support emoji : texte sans markup brut. */
function texteComposant(texte) {
  return texteSansMarkupEmote(habiller(texte));
}

function maillerEnPlace(noeud, cle) {
  if (noeud === null || noeud === undefined) return;
  if (typeof noeud === 'string' || typeof noeud !== 'object') return;
  if (noeud instanceof Set || noeud instanceof Map) return;
  let cles;
  try { cles = Object.keys(noeud); } catch { return; }

  // Discord ne parse PAS les mentions d'emotes dans les placeholders ni dans
  // les labels/descriptions des composants. Boutons et options ont un vrai
  // champ emoji à part : on migre l'icône de tête vers ce champ avant d'effacer
  // le markup du label. (C'est le bug du menu « Ajouter un membre » :
  // <a:ea_users:ID> était affiché littéralement dans le placeholder.)
  const bouton = noeud.type === 2 && typeof noeud.custom_id === 'string';
  const option = Object.prototype.hasOwnProperty.call(noeud, 'value')
    && typeof noeud.label === 'string' && typeof noeud.custom_id !== 'string';
  const texteComposant = typeof noeud.custom_id === 'string' || option
    || (typeof noeud.label === 'string' && typeof noeud.style === 'number'
      && (noeud.min_length !== undefined || noeud.required !== undefined));

  if ((bouton || option) && typeof noeud.label === 'string') {
    const habille = habiller(noeud.label);
    if (!noeud.emoji) {
      const emoji = detailsTagEmote(habille);
      if (emoji) { try { noeud.emoji = emoji; } catch { /* lecture seule */ } }
    }
    const propre = texteSansMarkupEmote(habille);
    if (propre !== noeud.label) { try { noeud.label = propre; } catch { /* lecture seule */ } }
  }

  for (const k of cles) {
    if (CLES_TEXTE_INTERDITES.has(k)) continue;
    let v;
    try { v = noeud[k]; } catch { continue; }
    if (k === 'emoji') { emojiEnPlace(noeud); continue; }
    if (typeof v === 'string') {
      if (!v) continue;
      const neuf = habiller(v);
      const nonRenduParDiscord = (k === 'placeholder' && (texteComposant || [3, 4, 5, 6, 7, 8].includes(noeud.type)))
        || (k === 'label' && texteComposant)
        || (k === 'description' && option);
      const resultat = nonRenduParDiscord ? texteSansMarkupEmote(neuf) : neuf;
      if (resultat !== v) { try { noeud[k] = resultat; } catch { /* lecture seule */ } }
    } else if (v && typeof v === 'object') {
      maillerEnPlace(v, k);
    }
  }
}

/** Habille un payload complet (reply, update, edit, followUp, send). */
function habillerPayload(payload) {
  if (!payload) return payload;
  if (typeof payload === 'string') return habiller(payload);
  if (typeof payload !== 'object') return payload;
  // Le nettoyage des champs non rendus par Discord reste actif même si la
  // bibliothèque ne s'est pas encore synchronisée (aucun besoin d'ID ici).
  maillerEnPlace(payload, '');
  return payload;
}

/**
 * Maille sur les points de sortie d'une interaction : à appeler en tête des
 * routers. showModal reste intact (limite Discord), tout le reste est habillé.
 */
const objetsDiscordMaillees = new WeakSet();

function envelopperMethode(cible, meth) {
  if (!cible || (typeof cible !== 'object' && typeof cible !== 'function')) return;
  if (objetsDiscordMaillees.has(cible)) return;
  const originaux = {};
  for (const nom of meth) {
    if (typeof cible[nom] !== 'function') continue;
    originaux[nom] = cible[nom].bind(cible);
  }
  if (!Object.keys(originaux).length) return;
  try {
    for (const [nom, original] of Object.entries(originaux)) {
      cible[nom] = async (...args) => {
        const p = args[0];
        if (typeof p === 'string') args[0] = habiller(p);
        else if (p && typeof p === 'object') args[0] = habillerPayload(p);
        return original(...args);
      };
    }
    objetsDiscordMaillees.add(cible);
  } catch { /* objet non extensible : les builders restent habillés en amont */ }
}

function maillerSorties(it) {
  if (!it || it.__emoutesMaille) return it;
  try { it.__emoutesMaille = true; } catch { /* interaction atypique */ }
  for (const meth of ['reply', 'update', 'editReply', 'followUp']) {
    if (typeof it[meth] !== 'function') continue;
    const original = it[meth].bind(it);
    try {
      it[meth] = async (...args) => {
        const p = args[0];
        if (typeof p === 'string') args[0] = habiller(p);
        else if (p && typeof p === 'object') args[0] = habillerPayload(p);
        return original(...args);
      };
    } catch { /* interaction atypique, les patchs de builders restent actifs */ }
  }
  envelopperMethode(it.channel, ['send']);
  envelopperMethode(it.message, ['edit']);
  return it;
}

// ─── Emojis d'application : « nom → <:nom:id> » ───
const appEmojis = new Map();
let syncFaite = false;
let syncEnCours = null;
let derniereLectureOk = false;

function texteEmoji(nom, id, anime) {
  return `<${anime ? 'a' : ''}:${nom}:${id}>`;
}

/** Recharge la liste des emojis possédés par l'application (globaux). */
async function chargerApplication(client) {
  if (!client || !client.application) return appEmojis;
  try {
    const liste = await client.application.emojis.fetch();
    appEmojis.clear();
    for (const e of liste.values()) appEmojis.set(e.name, { id: e.id, anime: !!e.animated });
    derniereLectureOk = true;
  } catch (erreur) {
    derniereLectureOk = false;
    console.error('⚠️ Lecture des emojis d\'application impossible :', erreur.message);
  }
  return appEmojis;
}

function fichierDe(cle) {
  const e = PAR_CLE.get(cleDe(cle) || cle);
  if (!e) return null;
  const chemin = path.join(DOSSIER_EMOTES, e.fichier);
  return fs.existsSync(chemin) ? chemin : null;
}

/**
 * Crée les emojis d'application manquants (180 au total).
 * Sûr à appeler à chaque démarrage : ne recrée rien, reprend là où il s'est arrêté.
 * @returns {Promise<{crees:number, presents:number, erreur?:string}>}
 */
async function synchroniserApplication(client, options = {}) {
  if (!client || !client.application) return { crees: 0, presents: 0, erreur: 'client non prêt' };
  if (syncEnCours) return syncEnCours;
  syncEnCours = (async () => {
    await chargerApplication(client);
    if (!derniereLectureOk) {
      syncEnCours = null;
      return { crees: 0, presents: etat().presents, erreur: 'lecture des emotes impossible ; aucune création tentée' };
    }
    let crees = 0;
    let arret = null;
    // Créer à côté des anciennes versions plutôt que les supprimer : les
    // messages historiques continuent ainsi à afficher leurs IDs d'origine.
    const aCreer = [...NOMS, ...CLES_GRANDES.map(nomGrand)].filter(nom => !appEmojis.has(nom));

    for (const nom of aCreer) {
      const chemin = fichierDe(nom);
      if (!chemin) continue;
      try {
        const emoji = await client.application.emojis.create({
          attachment: chemin,
          name: nom,
          reason: 'Bibliothèque officielle One Assist',
        });
        appEmojis.set(emoji.name, { id: emoji.id, anime: !!emoji.animated });
        crees += 1;
      } catch (erreur) {
        const code = erreur && (erreur.code || (erreur.rawError && erreur.rawError.code));
        if (code === 429) {
          const attente = Math.min((erreur.rawError && erreur.rawError.retry_after) || 60, 900);
          arret = `limite Discord : reprise dans ${Math.ceil(attente / 60)} min`;
          setTimeout(() => { syncEnCours = null; synchroniserApplication(client); }, attente * 1000);
          break;
        }
        console.error(`Emote ${nom} non créée :`, erreur.message);
      }
      // petite pause : on ne martèle pas l'API (180 créations au premier lancement)
      await new Promise(r => setTimeout(r, options.pause ?? 120));
    }

    syncFaite = true;
    syncEnCours = null;
    if (!options.silencieux) {
      const e = etat();
      console.log(`🎨 Bibliothèque d'emotes : ${e.presents}/${e.total} disponible(s) · agrandies ${e.grandesPresentes}/${CLES_GRANDES.length}` +
        (crees ? ` · ${crees} créée(s)` : '') + (arret ? ` · ${arret}` : ''));
    }
    return { crees, presents: etat().presents, erreur: arret };
  })();
  return syncEnCours;
}

// ─── Emojis de serveur (repli) : « guildId → Map(nom → <:nom:id>) » ───
const enCache = new Map();

function rafraichir(guild) {
  const table = new Map();
  if (guild && guild.emojis && guild.emojis.cache) {
    for (const emoji of guild.emojis.cache.values()) {
      if (PAR_CLE.has(emoji.name) || ANCIENNES[emoji.name]) {
        table.set(emoji.name, texteEmoji(emoji.name, emoji.id, emoji.animated));
      }
    }
  }
  enCache.set(guild ? guild.id : 'global', table);
  return table;
}

/**
 * Rend un emoji prêt à l'emploi.
 * 1) emoji d'application (fonctionne partout) → 2) emoji du serveur → 3) emoji classique.
 */
function ej(guildOrId, nom) {
  const cle = cleDe(nom) || nom;
  const app = applicationPour(cle);
  if (app) return texteEmoji(app.nom, app.id, app.anime);
  const id = guildOrId && typeof guildOrId === 'object' ? guildOrId.id : guildOrId;
  const table = enCache.get(id) || enCache.get('global');
  if (table && table.has(cle)) return table.get(cle);
  if (table && table.has(nom)) return table.get(nom);
  return SECOURS[cle] || SECOURS[nom] || '';
}

/** Version sans serveur : emoji d'application si possible, sinon emoji classique. */
function ejSecours(nom) {
  const cle = cleDe(nom) || nom;
  const app = applicationPour(cle);
  if (app) return texteEmoji(app.nom, app.id, app.anime);
  return SECOURS[cle] || SECOURS[nom] || '';
}

/** Forme utilisable dans un bouton / menu : objet emoji ou chaîne. */
function emojiPour(guildOrId, nom) {
  const texte = ej(guildOrId, nom);
  const m = /^<a?:(\w+):(\d+)>$/.exec(texte);
  if (m) return { id: m[2], name: m[1], animated: texte.startsWith('<a:') };
  return texte;
}

/** Vrai si la chaîne est déjà un emoji Discord personnalisé. */
function estEmojiPerso(valeur) {
  return /^<a?:\w+:\d+>$/.test(String(valeur || '').trim());
}

/** Extrait l'identifiant d'un emoji personnalisé (« <:nom:123>` » → {nom, id}). */
function detailEmoji(valeur) {
  const m = /^<a?:(\w+):(\d+)>$/.exec(String(valeur || '').trim());
  return m ? { nom: m[1], id: m[2], anime: String(valeur).startsWith('<a:') } : null;
}

/**
 * Vérifie qu'un emoji saisi par un administrateur est utilisable.
 * Accepte : emoji classique (« 🎫 »), emote de la bibliothèque, emoji perso du serveur.
 */
function validerEmoji(valeur, guild) {
  const texte = String(valeur || '').trim();
  if (!texte) return { ok: true, vide: true };
  if (estEmojiPerso(texte)) {
    const d = detailEmoji(texte);
    if (appEmojis.has(d.nom) && appEmojis.get(d.nom).id === d.id) return { ok: true, type: 'bibliotheque', ...d };
    const table = enCache.get(guild && guild.id) || new Map();
    if ([...table.values()].some(v => v.endsWith(`:${d.id}>`))) return { ok: true, type: 'serveur', ...d };
    if (appEmojis.has(d.nom)) return { ok: true, type: 'bibliotheque', ...d };
    return { ok: false, raison: "Cet emote n'existe plus dans la bibliothèque du bot." };
  }
  if (/\p{Extended_Pictographic}/u.test(texte)) return { ok: true, type: 'classique' };
  return { ok: false, raison: "Ce n'est pas un emoji valide." };
}

/** État de la bibliothèque : {presents, total, manquants[]}. */
function etat() {
  const manquants = NOMS.filter(nom => !appEmojis.has(nom));
  const manquantsGrands = CLES_GRANDES.filter(cle => !appEmojis.has(nomGrand(cle)));
  return { presents: NOMS.length - manquants.length, total: NOMS.length, manquants,
    grandesPresentes: CLES_GRANDES.length - manquantsGrands.length,
    grandesTotal: CLES_GRANDES.length, manquantsGrands, prete: manquants.length === 0 };
}

/** Emotes d'une catégorie (pour la bibliothèque de sélection). */
function emotesDe(categorie) {
  return catalogue.emotes.filter(e => !categorie || e.categorie === categorie);
}

/** Recherche par nom ou catégorie (la barre de recherche de la bibliothèque). */
function rechercher(texte) {
  const q = String(texte || '').toLowerCase().trim();
  if (!q) return catalogue.emotes;
  return catalogue.emotes.filter(e =>
    e.cle.includes(q) || e.categorie.includes(q) || (e.secours || '').includes(q));
}

/** L'emote existe-t-elle dans la bibliothèque ? */
function existe(nom) {
  return PAR_CLE.has(nom);
}

/** Une emote est-elle animée ? */
function estAnimee(nom) {
  const e = PAR_CLE.get(cleDe(nom) || nom);
  return !!e && e.genre === 'gif';
}

/** Texte prêt à coller dans un message (bibliothèque → repli). */
function texte(nom) {
  return `${ej(null, nom)} `.trim();
}

// ─── Compatibilité avec l'ancienne API (installation dans le serveur) ───
async function nettoyerDoublons(guild) {
  if (!guild || !guild.emojis) return 0;
  await guild.emojis.fetch().catch(() => null);
  const vus = new Set();
  let supprimes = 0;
  const tries = [...guild.emojis.cache.values()].sort((a, b) => (a.createdTimestamp || 0) - (b.createdTimestamp || 0));
  for (const emoji of tries) {
    if (!PAR_CLE.has(emoji.name)) continue;
    if (!vus.has(emoji.name)) { vus.add(emoji.name); continue; }
    try { await emoji.delete('One Assist : doublon'); supprimes += 1; } catch { /* ignoré */ }
  }
  if (supprimes) rafraichir(guild);
  return supprimes;
}

/**
 * Ancienne fonction « installer dans le serveur ».
 * Conservée pour compatibilité : elle ne fait plus rien si les emojis
 * d'application sont disponibles (c'est le cas normal).
 */
async function installer(guild) {
  rafraichir(guild);
  return { crees: 0, presents: appEmojis.size, erreur: null };
}

async function installerSiBesoin(guild) {
  rafraichir(guild);
  return { crees: 0, presents: appEmojis.size };
}

module.exports = {
  habillerPayload,
  maillerSorties,
  labelComposant,
  texteComposant,
  // catalogue
  CATEGORIES, NOMS, SECOURS, catalogue,
  emotesDe, rechercher, existe, estAnimee, cleDe, detailEmoji, estEmojiPerso, validerEmoji,
  // rendu
  ej, ejSecours, emojiPour, texte, etat,
  // remplacement automatique standard → gif « ea_ »
  habiller, REMPLACEMENTS,
  // application emojis
  chargerApplication, synchroniserApplication, appEmojis,
  // compatibilité
  installer, installerSiBesoin, rafraichir, nettoyerDoublons,
};
