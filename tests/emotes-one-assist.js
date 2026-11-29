/**
 * tests/emotes-one-assist.js — le remplacement automatique standard → gif « ea_ ».
 * Vérifie : la table, les variantes avec/sans U+FE0F, l'idempotence, le repli
 * silencieux quand la synchro n'est pas faite, et l'effet réel sur les builders
 * (boutons, cartes v2, embeds, options de menus).
 */
const emojis = require('../utils/emojis');
const fs = require('node:fs');
const path = require('node:path');

let ok = 0, ko = 0;
function test(nom, cond) {
  if (cond) { ok++; console.log('  ✅ ' + nom); }
  else { ko++; console.log('  ❌ ' + nom); process.exitCode = 1; }
}

const catalogue = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'assets', 'emotes', 'catalogue.json'), 'utf8'));
const ea = catalogue.emotes.filter(e => e.cle.startsWith('ea_'));
test('catalogue : 93 emotes ea_', ea.length === 93);
test('catalogue : version bumpée', /emotes-one-assist/.test(catalogue.version || ''));
const fichiersManquants = ea.filter(e => !fs.existsSync(path.join(__dirname, '..', 'assets', 'emotes', e.fichier)));
test('tous les fichiers gif existent', fichiersManquants.length === 0);
const secoursAbsents = ea.filter(e => !e.secours);
test('chaque ea_ a un émoji de secours', secoursAbsents.length === 0);

// ─── repli : RIEN n'est modifié tant que les emojis d'app ne sont pas là ───
emojis.appEmojis.clear();
test('repli sans synchro : texte intact', emojis.habiller('❌ Erreur ✅ OK ⚠️ Attention') === '❌ Erreur ✅ OK ⚠️ Attention');
test('habiller(null/undefined)', emojis.habiller(null) === null && emojis.habiller(undefined) === undefined);

// ─── remplacement avec « faux » emojis d'app ───
let i = 1000;
for (const e of ea) emojis.appEmojis.set(e.cle, { id: String(i++), anime: true });
const r1 = emojis.habiller('❌ Erreur');
test('❌ → <a:ea_cross:id>', /^<a:ea_cross:\d+> Erreur$/.test(r1));
const r2 = emojis.habiller('\u26A0\uFE0F Attention \u26A0');
test('variante avec et sans U+FE0F remplacées', (r2.match(/<a:ea_warning:/g) || []).length === 2 && !r2.includes('\u26A0'));
const r3 = emojis.habiller(emojis.habiller('🎫 Ticket ⏳'));
test('idempotent (jamais de double-remplacement)', r3 === emojis.habiller('🎫 Ticket ⏳') && !r3.includes('<a:ea_ticket:') === false);
test('texte sans émoji connu passe tel quel', emojis.habiller('bonjour toi') === 'bonjour toi');
test('emoji inconnu de la table conservé (🎉)', emojis.habiller('🎉 Fiesta').startsWith('🎉'));

// ─── le patch des builders ───
require('../utils/emotes-patch').appliquer();
const { ButtonBuilder, EmbedBuilder, StringSelectMenuOptionBuilder } = require('discord.js');
const btn = new ButtonBuilder().setEmoji('❌').setLabel('🗑️ Supprimer').setStyle(4);
const bj = JSON.parse(JSON.stringify(btn));
test('bouton : label et emoji habillés', /<a:ea_trash:\d+> Supprimer/.test(bj.label) && /ea_cross/.test(JSON.stringify(bj.emoji)));
const emb = new EmbedBuilder().setTitle('⚙️ Réglages').setDescription('✅ c\'est bon').addFields({ name: '🔒 Salon', value: '🔓 ouvert' });
const ej = JSON.parse(JSON.stringify(emb));
test('embed : titre, description, champs habillés',
  /<a:ea_gear:\d+>/.test(ej.title) && /<a:ea_check:\d+>/.test(ej.description)
  && /<a:ea_lock:\d+>/.test(ej.fields[0].name) && /<a:ea_unlock:\d+>/.test(ej.fields[0].value));
const opt = new StringSelectMenuOptionBuilder().setLabel('🎫 Ouvrir').setValue('o').setEmoji('➕');
const oj = JSON.parse(JSON.stringify(opt));
test('option de menu : label et emoji habillés', /<a:ea_ticket:\d+> Ouvrir/.test(oj.label) && /ea_plus/.test(JSON.stringify(oj.emoji)));
const { TextDisplayBuilder } = require('discord.js');
const td = new TextDisplayBuilder().setContent('🩺 Diagnostic · ℹ️ info');
test('carte v2 (TextDisplay) : contenu habillé', (td.data.content.match(/<a:ea_info:\d+>/g) || []).length === 2 && !td.data.content.includes('🩺'));
// le modal, lui, NE DOIT PAS être habillé (Discord n'affiche pas les custom là)
const { ModalBuilder } = require('discord.js');
const md = new ModalBuilder().setCustomId('x').setTitle('🎫 Ouvrir un ticket');
test('titre de modal NON touché (limite Discord)', md.data.title === '🎫 Ouvrir un ticket');

console.log(`\nemotes-one-assist : ${ok}/${ok + ko} ${ko ? '❌' : '✅'}`);
