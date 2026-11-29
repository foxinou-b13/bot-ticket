'use strict';
// Contrôles ciblés sur les vraies cartes et interactions, sans accès Discord.
const assert = require('node:assert/strict');
const emojis = require('../utils/emojis');
const store = require('../utils/store');
const h = require('../handlers/ticketHandler');
require('../utils/emotes-patch').appliquer();

(async () => {
  emojis.appEmojis.clear();
  for (const [i, e] of emojis.catalogue.emotes.entries()) {
    emojis.appEmojis.set(e.cle, { id: String(900000000000000000n + BigInt(i)), anime: e.genre === 'gif' });
  }
  const t = { guildId: 'g', numero: 1, userId: 'user', membres: [], staffRoleIds: [] };
  const attente = JSON.stringify(h.carteTicket(t).toJSON());
  const pris = JSON.stringify(h.carteTicket({ ...t, claimedBy: 'staff' }).toJSON());
  assert.match(attente, /<a:ea_hourglass:\d+> \*\*Statut/);
  assert.match(pris, /<a:ea_headset:\d+> \*\*Statut/);
  assert.doesNotMatch(pris, /<a:ea_hourglass:\d+> \*\*Statut/);

  // Parcours réel de la bibliothèque, avec un store isolé en mémoire.
  const ancienGetGuild = store.getGuild;
  store.getGuild = () => ({ bouton: { items: [{ id: 'i1', label: 'Aide' }] } });
  let sortie;
  async function interaction(id, values = []) {
    sortie = null;
    const it = { guild: { id: 'g' }, guildId: 'g', customId: id, values,
      member: { permissions: { has: () => true } },
      update: async p => { sortie = JSON.parse(JSON.stringify(p)); },
      reply: async p => { sortie = JSON.parse(JSON.stringify(p)); },
    };
    await h.handleButton(it);
    assert.ok(sortie, 'la bibliothèque doit répondre');
    return sortie;
  }
  function chercher(noeud, pred, resultats = []) {
    if (!noeud || typeof noeud !== 'object') return resultats;
    if (pred(noeud)) resultats.push(noeud);
    for (const v of Object.values(noeud)) chercher(v, pred, resultats);
    return resultats;
  }
  const accueil = await interaction('tktb:emote-biblio:i1');
  const menu = chercher(accueil, x => x.custom_id === 'tktb:emote-cat:i1')[0];
  assert.ok(menu);
  const noms = Object.fromEntries(menu.options.map(o => [o.value, o.emoji?.name]));
  assert.equal(noms.oneassist, 'ea_ticket');
  assert.equal(noms.staff, 'ea_shield');
  assert.equal(noms.tickets, 'ea_ticket');
  assert.equal(noms.systeme, 'ea_gear');
  assert.equal(menu.options.find(o => o.value === 'oneassist').label, 'One Assist');
  const page = await interaction('tktb:emote-page:i1:oneassist:1');
  const boutons = chercher(page, x => x.type === 2 && x.custom_id?.startsWith('tktb:emote-page:'));
  assert.equal(boutons.find(b => b.label === 'Précédentes')?.emoji?.name, 'ea_arrow_left');
  assert.equal(boutons.find(b => b.label.startsWith('Suivantes'))?.emoji?.name, 'ea_arrow_right');
  store.getGuild = ancienGetGuild;

  emojis.appEmojis.clear();
  assert.equal(emojis.ej('g', 'oa_pris'), '🎧');
  assert.equal(emojis.ej('g', 'oa_epingle'), '🏷️');
  assert.equal(emojis.emojiPour('g', 'oa_ajouter'), '➕');
  assert.equal(emojis.emojiPour('g', 'oa_retirer'), '➖');
  assert.equal(emojis.ej('g', 'oa_question'), '❓');
  assert.equal(emojis.ej('g', 'ea_bug'), '🐛');
  assert.equal(emojis.ej('g', 'ea_calendar'), '📅');
  assert.equal(emojis.ej('g', 'ea_toggle_on'), '🟢');
  assert.equal(emojis.ej('g', 'ea_toggle_off'), '⚪');
  assert.deepEqual(emojis.catalogue.emotes.filter(e => e.cle.startsWith('ea_') && e.secours === '🎫').map(e => e.cle), ['ea_ticket']);
  console.log('Pertinence : statuts, catégories, pagination et replis OK.');
})().catch(e => { console.error(e); process.exitCode = 1; });
