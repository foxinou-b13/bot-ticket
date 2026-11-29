'use strict';
// Migration additive simulée : aucune suppression, anciennes références intactes,
// nouvelles sorties sur les GIF agrandis, avec repli pendant la synchronisation.
const assert = require('node:assert/strict');
const emojis = require('../utils/emojis');
const { ButtonBuilder } = require('discord.js');
require('../utils/emotes-patch').appliquer();

(async () => {
  const vivantes = new Map();
  for (const [i, e] of emojis.catalogue.emotes.entries()) {
    vivantes.set(e.cle, { name: e.cle, id: String(100000000000000000n + BigInt(i)), animated: e.genre === 'gif' });
  }
  const old = vivantes.get('ea_lock');
  const oldTicket = vivantes.get('ea_ticket');
  let demandes = 0, suppressions = 0, refuseLecture = false;
  const client = { application: { emojis: {
    fetch: async () => { if (refuseLecture) throw new Error('lecture test impossible'); return new Map(vivantes); },
    create: async ({ name, attachment }) => {
      assert.ok(name.endsWith('_g128'));
      assert.ok(attachment.endsWith(`/${name.slice(0, -5)}.gif`));
      assert.ok(!vivantes.has(name));
      const e = { name, id: String(800000000000000000n + BigInt(demandes++)), animated: true };
      vivantes.set(name, e); return e;
    },
    delete: async () => { suppressions++; throw new Error('suppression interdite'); },
  } } };
  await emojis.chargerApplication(client);
  assert.equal(emojis.ej(null, 'ea_lock'), `<a:ea_lock:${old.id}>`);
  assert.equal(emojis.etat().manquantsGrands.length, 93);
  assert.equal(emojis.habiller('🔒 Fermé'), `<a:ea_lock:${old.id}> Fermé`);

  const resultat = await emojis.synchroniserApplication(client, { pause: 0, silencieux: true });
  assert.equal(resultat.crees, 93);
  assert.equal(suppressions, 0);
  assert.equal(vivantes.get('ea_lock').id, old.id);
  assert.equal(emojis.etat().presents, 363);
  assert.equal(emojis.etat().grandesPresentes, 93);
  assert.equal(emojis.etat().manquantsGrands.length, 0);
  const grand = vivantes.get('ea_lock_g128');
  assert.equal(emojis.ej(null, 'oa_fermer'), `<a:ea_lock_g128:${grand.id}>`);
  assert.equal(emojis.habiller('🔒 Fermé'), `<a:ea_lock_g128:${grand.id}> Fermé`);
  assert.equal(emojis.habiller(`<a:ea_lock:${old.id}>`), `<a:ea_lock_g128:${grand.id}>`);
  assert.equal(emojis.habiller('<a:ea_lock:222222222222222222>'), '<a:ea_lock:222222222222222222>');
  assert.equal(emojis.habiller(emojis.habiller('🔒')), emojis.habiller('🔒'));
  const brut = { components: [{ type: 1, components: [
    { type: 2, style: 1, custom_id: 'ouvrir', label: 'Ouvrir', emoji: { name: 'ea_ticket', id: oldTicket.id, animated: true } },
    { type: 2, style: 1, custom_id: 'serveur', label: 'Autre', emoji: { name: 'ea_ticket', id: '222222222222222222', animated: true } },
  ] }] };
  emojis.habillerPayload(brut);
  const [modifie, personnel] = brut.components[0].components;
  assert.equal(modifie.emoji.name, 'ea_ticket_g128');
  assert.equal(modifie.emoji.id, vivantes.get('ea_ticket_g128').id);
  assert.equal(personnel.emoji.id, '222222222222222222');
  const btn = new ButtonBuilder().setCustomId('fermer').setLabel('Fermer').setEmoji('🔒').setStyle(2).toJSON();
  assert.equal(btn.emoji.name, 'ea_lock_g128');
  const reex = await emojis.synchroniserApplication(client, { pause: 0, silencieux: true });
  assert.equal(reex.crees, 0);
  assert.equal(demandes, 93);
  refuseLecture = true;
  const echec = await emojis.synchroniserApplication(client, { pause: 0, silencieux: true });
  assert.match(echec.erreur, /aucune création/);
  assert.equal(demandes, 93);
  assert.equal(suppressions, 0);
  console.log('Migration : 93 créations additionnelles simulées, anciens IDs conservés et replis OK.');
})().catch(e => { console.error(e); process.exitCode = 1; });
