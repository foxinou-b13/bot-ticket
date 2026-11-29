'use strict';
/**
 * tests/audit-emotes-surfaces.js — arpentage de TOUTES les sorties du bot,
 * avec quatre règles vérifiées sur chaque payload réellement produit.
 *
 *   1. aucun émoji unicode connu ne subsiste brut (le panneau, la carte du
 *      ticket, chaque option de menu, chaque bouton, le modal, le DM, le
 *      journal, chaque message d erreur) ;
 *   2. aucune balise d emote abîmée (« :ea_ticket: » sans chevron ni id) ;
 *   3. toute emote citée existe dans le catalogue ET avec l id courant ;
 *   4. toute emote citée remplit le cadre 128² (dessin ≥ 90 %) — c est la
 *      règle qui garantit la TAILLE, pas seulement le remplacement.
 *
 * Les payloads viennent des VRAIS routers (handleButton / handleSelectMenu /
 * handleModal), atteints en partant des points d entrée réels puis en cliquant
 * tout ce que le bot affiche (découverte en profondeur, comme la marche
 * complète). Rien n est envoyé sur Discord : on audite l objet JSON exact que
 * le bot transmettrait.
 *
 *   node tests/audit-emotes-surfaces.js
 *   node tests/audit-emotes-surfaces.js --detail     # liste chaque souci
 */
const fs = require('node:fs');
const path = require('node:path');

const store = require('../utils/store');
const emojis = require('../utils/emojis');
const h = require('../handlers/ticketHandler');
const catalogue = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'emotes', 'catalogue.json'), 'utf8'));
const PAR_CLE = new Map(catalogue.emotes.map(e => [e.cle, e]));

// bibliothèque « vivante » reconstituée pour la simulation
let grein = 0;
emojis.appEmojis.clear();
for (const e of catalogue.emotes) emojis.appEmojis.set(e.cle, { id: String(900000000000 + grein++), anime: /\.gif$/i.test(e.fichier) });
require('../utils/emotes-patch').appliquer();
store.charger();

const UNICODE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu;
const BALISE = /<a?:([a-zA-Z0-9_]+):(\d+)>/g;
const ORPHELIN = /(?<![<a]):([a-zA-Z][a-zA-Z0-9_]{2,39}):(?!\d)/g;
const DETAIL = process.argv.includes('--detail');

function norm(p) { try { return JSON.parse(JSON.stringify(p)); } catch { return null; } }
function txt(p) { try { return typeof p === 'string' ? p : JSON.stringify(p || {}); } catch { return ''; } }

/** Composants interactifs d un payload, à toute profondeur (cartes v2 incluses). */
function composants(p) {
  const out = [];
  const j = norm(p);
  if (!j) return out;
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const x of node) walk(x); return; }
    if (typeof node.custom_id === 'string' && node.custom_id) {
      const t = node.type;
      if (t === 2) { if (!node.disabled) out.push({ genre: 'button', id: node.custom_id }); }
      else if (t === 3) for (const o of node.options || []) out.push({ genre: 'select', id: node.custom_id, valeur: o.value });
      else if (t === 5 || t === 6) out.push({ genre: 'select', id: node.custom_id, valeur: 'u1' });
      else if (t === 7) out.push({ genre: 'select', id: node.custom_id, valeur: 'role-staff' });
      else if (t === 8) out.push({ genre: 'select', id: node.custom_id, valeur: 'c-new' });
    }
    for (const k of Object.keys(node)) if (k === 'components' || k === 'accessory') walk(node[k]);
  };
  walk(j.components || j);
  return out;
}

/** Chaînes VISIBLES d un payload (les champs techniques sont exclus). */
function chaines(noeud, sortie = [], cle = '') {
  if (typeof noeud === 'string') { if (noeud) sortie.push([cle, noeud]); return sortie; }
  if (Array.isArray(noeud)) { noeud.forEach((v, i) => chaines(v, sortie, `${cle}[${i}]`)); return sortie; }
  if (noeud && typeof noeud === 'object') {
    for (const [k, v] of Object.entries(noeud)) {
      if (k === 'custom_id' || k === 'value' || k === 'url' || k === 'type' || k === 'style' || k === 'options' && false) continue;
      chaines(v, sortie, cle ? `${cle}.${k}` : k);
    }
  }
  return sortie;
}

// ════════════════ SERVEURS SIMULÉS : mode MENU et mode BOUTON ════════════════
const TYPES = [
  { id: 'type-aide', nom: 'Support général', emoji: '💬', description: 'Une question générale', salon: 'support', staffRoleIds: ['role-staff'] },
  { id: 'type-sign', nom: 'Signalement', emoji: '🐛', description: 'Un bug à signaler', salon: 'signalement', staffRoleIds: [] },
];
const SERVEURS = {
  'g-menu': {
    categoryId: 'cat-1', logChannelId: 'log-1', panelChannelId: 'pan-1', staffRoleIds: ['role-staff'],
    panelMode: 'MENU', panelMessageId: 'm-panneau', panelSent: true, types: TYPES, bouton: null,
  },
  'g-bouton': {
    categoryId: 'cat-2', logChannelId: 'log-2', panelChannelId: 'pan-2', staffRoleIds: ['role-staff'],
    panelMode: 'BOUTON', panelMessageId: 'm-panneau-b', panelSent: true, types: [],
    bouton: {
      configure: true, categoryId: 'cat-2', panelChannelId: 'pan-2', logChannelId: 'log-2',
      staffRoleIds: ['role-staff'], panelMessageId: 'm-panneau-b',
      items: [
        { id: 'i1', label: 'Aide', emoji: '💬', couleur: 'bleu', categoryId: null, staffRoleIds: [] },
        { id: 'i2', label: 'Signalement', emoji: '🐞', couleur: 'rouge', categoryId: null, staffRoleIds: ['role-staff'] },
      ],
      panel: { titre: 'Support du serveur', description: 'Un bouton par besoin', image: null, bouton: null },
    },
  },
};

// ════════════════ MOCKS D INTERACTIONS ════════════════
function ctx(G, cap) {
  const canal = {
    id: 'c-x', name: 'ticket-8-aide', type: 0,
    send: async p => { (cap.envois = cap.envois || []).push(p); return { id: 'm-y', pin: async () => ({}), edit: async () => ({}), delete: async () => ({}), startThread: async () => ({ id: 'th-1', send: async p2 => { (cap.envois = cap.envois || []).push(p2); return {}; } }) }; },
    delete: async () => ({}), edit: async () => canal, setTopic: async () => ({}), setName: async () => ({}), setArchived: async () => ({}),
    permissionOverwrites: { edit: async () => ({}), delete: async () => ({}) },
    messages: { fetch: async () => ({ filter: () => new Map(), find: () => null, size: 0, array: () => [], first: () => null }), send: async p => { (cap.envois = cap.envois || []).push(p); return { id: 'm-log' }; } },
    isTextBased: () => true, threads: { create: async () => ({ id: 'th-1', send: async () => ({}), members: { add: async () => ({}) } }), cache: new Map() },
  };
  const guild = {
    id: G, name: 'Serveur test',
    roles: { everyone: { id: 'every' }, cache: new Map([['role-staff', { id: 'role-staff', name: 'Staff' }]]) },
    members: { me: { id: 'bot-1' }, fetch: async () => ({ id: 'u1', user: { username: 'Membre', bot: false, id: 'u1' }, roles: { add: async () => ({}) } }) },
    channels: { fetch: async () => canal, create: async o => ({ ...canal, id: 'c-new', name: (o && o.name) || 'nouveau' }), cache: new Map([['c-x', canal], ['log-1', canal], ['log-2', canal], ['pan-1', canal], ['pan-2', canal]]) },
    emojis: { cache: new Map(), create: async () => ({ id: 'e-new', name: 'ea_test' }) },
  };
  canal.guild = guild;
  return { canal, guild };
}

const CHAMPS = {
  nom: 'Type audit', emoji: '💬', desc: 'une description', description: 'une description',
  titre: 'TITRE DU PANNEAU', selecteur: 'Choisis un type', image: '', sujet: 'sujet test',
  raison: 'raison test', libelle: 'Aide', texte: 'coucou', q: 'recherche', newtype: 'Type audit',
  couleur: 'bleu', canal: 'c-x', salon: 'c-x', role: 'role-staff', label: 'Aide',
};

function inter(G, over, cap) {
  const { guild, canal } = ctx(G, cap);
  const it = {
    guild, guildId: G, channel: canal, channelId: 'c-x',
    member: { permissions: { has: () => true }, roles: { add: async () => ({}), remove: async () => ({}), cache: new Set(['role-staff']) }, id: over.userId || 'u1', user: { id: over.userId || 'u1', username: 'Membre', bot: false, tag: 'Membre#1', displayAvatarURL: () => '' }, displayAvatarURL: () => '', roles_: null },
    user: { id: over.userId || 'u1', username: 'Membre', bot: false, tag: 'Membre#1', displayAvatarURL: () => '', send: async p => { (cap.dms = cap.dms || []).push(p); return {}; } },
    client: {
      user: { id: 'bot-1' }, emojis: {},
      guilds: { cache: new Map([[G, guild]]) },
      channels: { cache: new Map([['c-x', canal], ['c-new', canal], ['log-1', canal], ['log-2', canal], ['pan-1', canal], ['pan-2', canal]]) },
      users: { fetch: async () => ({ send: async p => { (cap.dms = cap.dms || []).push(p); return {}; }, id: 'u1', username: 'Membre' }) },
    },
    replied: false, deferred: false, isRepliable: () => true,
    isButton: () => true, isStringSelectMenu: () => true, isAnySelectMenu: () => true, isModalSubmit: () => true,
    customId: over.customId, values: over.values || [],
    fields: over.fields || null,
    showModal: async m => { cap.fait = 'modal'; cap.modal = m; },
    reply: async p => { cap.fait = 'reply'; cap.premier = p; return {}; },
    deferReply: async () => { cap.fait = 'defer'; }, deferUpdate: async () => { cap.fait = 'deferUpdate'; },
    update: async p => { cap.fait = 'update'; cap.premier = p; return {}; },
    editReply: async p => { cap.fait = 'editReply'; cap.premier = p; return {}; },
    followUp: async p => { (cap.suivis = cap.suivis || []).push(p); return {}; },
    message: { id: 'm-msg', edit: async p => { cap.premier = p; return it.message; }, components: [], embeds: [] },
  };
  if (it.fields) it.fields.getTextInputValue = it.fields.getTextInputValue || (n => CHAMPS[String(n).split(':').pop()] || 'x');
  return it;
}

// ════════════════ ARPENTAGE ════════════════
const SEMENCES = {
  'g-menu': [
    { genre: 'select', id: 'tkt:main', valeur: 'type-aide' },
    { genre: 'select', id: 'tkt:main', valeur: 'type-sign' },
    { genre: 'button', id: 'tkt:panel-channel' },
    { genre: 'button', id: 'tkt:m-newtype' },
    { genre: 'button', id: 'tkt:cat:pan-1' },
    { genre: 'button', id: 'ticket:ouvrir:type-aide' },
    // reproduit la capture mobile : le placeholder du UserSelectMenu « Ajouter
    // un membre » contenait <a:ea_users:ID> en texte brut.
    { genre: 'button', id: 'ticket:ajouter-membre' },
    { genre: 'button', id: 'ticket:ouvrir:inexistant' },
    { genre: 'button', id: 'bouton:mort:zzzzzz' },
  ],
  'g-bouton': [
    { genre: 'button', id: 'tktb:etape:1' },
    { genre: 'button', id: 'tktb:btn:i1' },
    { genre: 'button', id: 'tktb:btn:i2' },
    { genre: 'button', id: 'tktb:btn:mort' },
    { genre: 'button', id: 'tktb:items' },
    { genre: 'button', id: 'tktb:emote-biblio:0' },
    { genre: 'button', id: 'bouton:mort:zzzzzz' },
  ],
};

const soucis = [];
const stats = { surfaces: 0, payloads: 0, emotes: new Map(), unicodeBrut: 0, orphelines: 0, idsFaux: 0, horsGabarit: 0 };

function auditer(source, payload) {
  const brut = norm(payload);
  if (!brut) return;
  stats.payloads++;
  auditerChampsSansMarkup(source, brut);
  const lignes = chaines(brut);
  const visible = lignes.map(([, v]) => v).join('\n');
  // règle 1 · unicode CONNU resté brut
  const restants = [...new Set([...visible.matchAll(UNICODE)].map(m => m[0]))].filter(c => {
    const nu = c.replace(/\uFE0F$/, '');
    return emojis.REMPLACEMENTS[c] || emojis.REMPLACEMENTS[nu] || emojis.REMPLACEMENTS[nu + '\uFE0F'];
  });
  if (restants.length) { stats.unicodeBrut += restants.length; soucis.push(`${source} : unicode connu resté brut → ${restants.join(' ')}`); }
  // règle 2 · balise orpheline
  const orph = [...new Set([...visible.matchAll(ORPHELIN)].map(m => m[1]).filter(n => PAR_CLE.has(n) || emojis.cleDe(n)))];
  if (orph.length) { stats.orphelines += orph.length; soucis.push(`${source} : balise orpheline → ${orph.join(' ')}`); }
  // règles 3 et 4 · emotes citées
  for (const m of visible.matchAll(BALISE)) {
    const [, nom, id] = m;
    stats.emotes.set(nom, (stats.emotes.get(nom) || 0) + 1);
    const entree = PAR_CLE.get(nom);
    if (!entree) { stats.idsFaux++; soucis.push(`${source} : emote « ${nom} » absente du catalogue`); continue; }
    const connu = emojis.appEmojis.get(nom);
    if (!connu || connu.id !== id) { stats.idsFaux++; soucis.push(`${source} : id de « ${nom} » faux (${id})`); }
    if ((entree.remplissage || 0) < 0.9) { stats.horsGabarit++; soucis.push(`${source} : « ${nom} » ne remplit le cadre (${Math.round((entree.remplissage || 0) * 100)} %)`); }
  }
}

function auditerChampsSansMarkup(source, noeud, chemin = '') {
  if (Array.isArray(noeud)) { noeud.forEach((v, i) => auditerChampsSansMarkup(source, v, `${chemin}[${i}]`)); return; }
  if (!noeud || typeof noeud !== 'object') return;
  const option = Object.prototype.hasOwnProperty.call(noeud, 'value') && typeof noeud.label === 'string';
  const composant = typeof noeud.custom_id === 'string' || option;
  for (const [k, v] of Object.entries(noeud)) {
    const texteNonRendu = (k === 'placeholder' && composant)
      || (k === 'label' && composant)
      || (k === 'description' && option);
    if (texteNonRendu && typeof v === 'string' && /<a?:[a-z0-9_]+:\d+>/i.test(v)) {
      soucis.push(`${source} ${chemin}.${k} : markup d'emote dans un champ où Discord ne le rend pas → ${v.slice(0, 80)}`);
      stats.idsFaux++;
    } else if (v && typeof v === 'object') {
      auditerChampsSansMarkup(source, v, `${chemin}.${k}`);
    }
  }
}

function chercherComposant(noeud, customId) {
  if (Array.isArray(noeud)) { for (const v of noeud) { const trouve = chercherComposant(v, customId); if (trouve) return trouve; } return null; }
  if (!noeud || typeof noeud !== 'object') return null;
  if (noeud.custom_id === customId) return noeud;
  for (const v of Object.values(noeud)) { const trouve = chercherComposant(v, customId); if (trouve) return trouve; }
  return null;
}

function auditerModal(source, payload) {
  const visible = chaines(norm(payload) || {}).map(([, v]) => v).join('\n');
  stats.payloads++;
  const fausses = [...new Set([...visible.matchAll(BALISE)].map(m => m[0]))];
  if (fausses.length) { stats.idsFaux++; soucis.push(`${source} : balise d'emote dans un formulaire (non rendue par Discord) → ${fausses.slice(0, 3).join(' ')}`); }
}

async function arpenter(G) {
  const deja = new Set();
  let file = SEMENCES[G].map(s => ({ ...s, profondeur: 0 }));
  while (file.length) {
    const suivante = [];
    for (const c of file) {
      const cle = `${c.genre}|${c.id}|${c.valeur || ''}`;
      if (deja.has(cle)) continue;
      deja.add(cle);
      stats.surfaces++;
      const cap = {};
      try {
        if (c.genre === 'modal') {
          const it = inter(G, { customId: c.id, fields: { getTextInputValue: n => CHAMPS[String(n).split(':').pop()] || CHAMPS[n] || 'x' } }, cap);
          await h.handleModal(it);
        } else if (c.genre === 'select') {
          await h.handleSelectMenu(inter(G, { customId: c.id, values: [c.valeur] }, cap));
        } else {
          await h.handleButton(inter(G, { customId: c.id }, cap));
        }
      } catch (e) {
        soucis.push(`${c.genre} ${c.id} : CRASH ${e.message}`);
        continue;
      }
      // un FORMULAIRE (modal) est audité à part : Discord n'y rend PAS les
      // emotes custom, donc la règle est inversée — il ne doit surtout pas en
      // contenir, et l'émoji unicode y est la seule chose qui s'affiche.
      const rendus = [cap.premier, ...(cap.envois || []), ...(cap.dms || []), ...(cap.suivis || [])].filter(Boolean);
      if (c.id === 'ticket:ajouter-membre') {
        const select = chercherComposant(rendus.map(norm), 'ticket:membre-choix');
        if (!select) soucis.push(`${G} · ${c.id} : le UserSelectMenu réel n'a pas été capturé`);
        else if (select.placeholder !== 'Choisis le(s) membre(s) à ajouter' || /<a?:/.test(select.placeholder || '')) {
          soucis.push(`${G} · ${c.id} : placeholder inattendu/non rendu → ${select.placeholder}`);
        }
      }
      for (const [i, p] of rendus.entries()) auditer(`${G} · ${c.genre} ${c.id} [${i}]`, p);
      if (cap.modal) auditerModal(`${G} · modal ${c.id}`, cap.modal);
      if (c.profondeur < 3) {
        for (const p of rendus) for (const n of composants(p)) if (!deja.has(`${n.genre}|${n.id}|${n.valeur || ''}`)) suivante.push({ ...n, profondeur: c.profondeur + 1 });
        // un formulaire montré → on le soumet vraiment (id et champs réels)
        if (cap.fait === 'modal' && cap.modal && cap.modal.custom_id) suivante.push({ genre: 'modal', id: cap.modal.custom_id, profondeur: c.profondeur + 1 });
      }
      if (suivante.length > 400) break;
    }
    file = suivante;
  }
  return deja.size;
}

(async () => {
  for (const [G, conf] of Object.entries(SERVEURS)) {
    store.setGuild(G, conf);
    store.addTicket(G, 'c-x', { userId: 'u1', staffRoleIds: ['role-staff'], membres: [], messageId: 'm-msg', numero: 8 });
  }
  const nb = [];
  for (const G of Object.keys(SERVEURS)) nb.push(await arpenter(G));
  console.log(`serveurs simulés : ${Object.keys(SERVEURS).join(', ')} · points de clic atteints : ${nb.join(' + ')}`);
  console.log(`surfaces visitées : ${stats.surfaces} · payloads audités : ${stats.payloads} · emotes différentes vues : ${stats.emotes.size}`);
  console.log(`unicode connu resté brut : ${stats.unicodeBrut} · balises orphelines : ${stats.orphelines} · ids invalides : ${stats.idsFaux} · emotes hors gabarit : ${stats.horsGabarit}`);
  if (soucis.length) {
    console.log(`\n⚠️ ${soucis.length} souci(s) :`);
    const vus = new Set();
    for (const s of soucis) { const c = s.replace(/[0-9]{6,}/g, 'N'); if (vus.has(c) && !DETAIL) continue; vus.add(c); console.log('  · ' + s); if (vus.size > 24) { console.log(`  … ${soucis.length - vus.size} autres (--detail pour tout voir)`); break; } }
  }
  const ko = soucis.length;
  console.log(`\naudit-emotes-surfaces : ${stats.payloads - ko < 0 ? 0 : 'OK'}${ko ? ` — ${ko} souci(s) ❌` : ' · aucune sortie entachée ✅'}`);
  process.exitCode = ko ? 1 : 0;
})();
