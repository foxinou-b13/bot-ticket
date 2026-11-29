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
const { ButtonBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } = require('discord.js');
const btn = new ButtonBuilder().setEmoji('❌').setLabel('🗑️ Supprimer').setStyle(4);
const bj = JSON.parse(JSON.stringify(btn));
test('bouton : libellé sans markup, icône séparée', bj.label === 'Supprimer' && bj.emoji?.name === 'ea_cross');
const btnIcon = new ButtonBuilder().setCustomId('audit:icone').setLabel('🗑️ Supprimer').setStyle(4);
const bi = JSON.parse(JSON.stringify(btnIcon));
test('bouton : icône de tête migrée dans le champ emoji', bi.label === 'Supprimer' && bi.emoji?.name === 'ea_trash');
const emb = new EmbedBuilder().setTitle('⚙️ Réglages').setDescription('✅ c\'est bon').addFields({ name: '🔒 Salon', value: '🔓 ouvert' });
const ej = JSON.parse(JSON.stringify(emb));
test('embed : titre, description, champs habillés',
  /<a:ea_gear:\d+>/.test(ej.title) && /<a:ea_check:\d+>/.test(ej.description)
  && /<a:ea_lock:\d+>/.test(ej.fields[0].name) && /<a:ea_unlock:\d+>/.test(ej.fields[0].value));
const opt = new StringSelectMenuOptionBuilder().setLabel('🎫 Ouvrir').setValue('o').setEmoji('➕');
const oj = JSON.parse(JSON.stringify(opt));
test('option de menu : libellé sans markup et emoji séparé', oj.label === 'Ouvrir' && oj.emoji?.name === 'ea_plus');
const optIcon = new StringSelectMenuOptionBuilder().setLabel('🎫 Ouvrir').setValue('o2');
const oi = JSON.parse(JSON.stringify(optIcon));
test('option de menu : icône de tête migrée dans le champ emoji', oi.label === 'Ouvrir' && oi.emoji?.name === 'ea_ticket');
const menuUI = new StringSelectMenuBuilder().setCustomId('audit:personnes').setPlaceholder('👥 Choisis les membres');
menuUI.addOptions(new StringSelectMenuOptionBuilder().setLabel('👥 Membre à ajouter').setValue('member').setDescription('🛡️ Accès au ticket'));
const menuData = JSON.parse(JSON.stringify(menuUI));
test('placeholder : texte clair, aucun markup non rendu', menuData.placeholder === 'Choisis les membres' && !/<a?:/.test(menuData.placeholder));
const users = emojis.appEmojis.get('ea_users');
const placeholderBrut = { type: 5, custom_id: 'ticket:ajouter-membre', placeholder: `<a:ea_users:${users.id}> Choisis le(s) membre(s) à ajouter` };
emojis.habillerPayload(placeholderBrut);
test('régression capture : placeholder réel « Ajouter un membre » nettoyé', placeholderBrut.placeholder === 'Choisis le(s) membre(s) à ajouter' && !/<a?:/.test(placeholderBrut.placeholder));
test('option : texte clair, icône dans emoji, description sans markup', menuData.options[0].label === 'Membre à ajouter' && menuData.options[0].emoji?.name === 'ea_users' && menuData.options[0].description === 'Accès au ticket');
const { TextDisplayBuilder } = require('discord.js');
const td = new TextDisplayBuilder().setContent('🩺 Diagnostic · ℹ️ info');
test('carte v2 (TextDisplay) : contenu habillé', (td.data.content.match(/<a:ea_info:\d+>/g) || []).length === 2 && !td.data.content.includes('🩺'));

// Filet de sortie : les payloads écrits en objets bruts sont habillés sans
// convertir/détruire les builders, et les custom_id restent des routes intactes.
const brut = { components: [{ type: 1, components: [{ type: 2, style: 1, custom_id: 'ticket:ouvrir:abc', label: '✅ Valider', emoji: { name: '🗑️' } }] }] };
emojis.habillerPayload(brut);
test('payload brut : emoji de composant converti au format Discord', brut.components[0].components[0].emoji.name === 'ea_trash' && /^\d+$/.test(brut.components[0].components[0].emoji.id));
test('payload brut : custom_id intact, libellé sans markup', brut.components[0].components[0].custom_id === 'ticket:ouvrir:abc' && brut.components[0].components[0].label === 'Valider' && !/<a?:/.test(brut.components[0].components[0].label));
const rang = new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('ticket:valider').setLabel('✅ OK').setStyle(1));
const payBuilder = { components: [rang], embeds: [emb] };
emojis.habillerPayload(payBuilder);
test('payload builders : ActionRowBuilder et EmbedBuilder gardent leur classe', payBuilder.components[0] instanceof ActionRowBuilder && payBuilder.embeds[0] instanceof EmbedBuilder);
test('payload builders : libellé, emoji et custom_id sérialisés au bon endroit', payBuilder.components[0].toJSON().components[0].label === 'OK' && payBuilder.components[0].toJSON().components[0].emoji?.name === 'ea_check' && payBuilder.components[0].toJSON().components[0].custom_id === 'ticket:valider');
// ─── gabarit : les emotes doivent remplir le cadre comme un émoji classique ───
// Discord rend un emoji custom dans un carré (22 px en ligne, 16 px en bouton) en
// prenant l IMAGE entière comme cadre : un dessin de 90 px sur 128 paraît à 15 px.
// Le recadrage (tools/recadrer-emotes.js) doit donc laisser AU MOINS 90 % du cadre.
const { execFileSync } = require('node:child_process');
let horsGabarit = [];
let pngEnErreur = 0;
for (const e of catalogue.emotes) {
  const chemin = path.join(__dirname, '..', 'assets', 'emotes', e.fichier);
  if (!fs.existsSync(chemin)) continue;
  if (typeof e.remplissage === 'number' && e.remplissage < 0.9) horsGabarit.push(`${e.cle} (${Math.round(e.remplissage * 100)} %)`);
  const dim = execFileSync('magick', ['identify', '-format', '%wx%h', chemin + '[0]'], { encoding: 'utf8' });
  if (dim !== '128x128') horsGabarit.push(`${e.cle} (cadre ${dim})`);
}
test(`gabarit : toutes les emotes remplissent ≥ 90 % du cadre 128² (${catalogue.emotes.length} fichiers)`, horsGabarit.length === 0);
if (horsGabarit.length) console.log('     → ' + horsGabarit.slice(0, 8).join(', '));

// les clés historiques ne doivent plus tomber sur un PNG statique hors gabarit
const clesHistoriques = ['oa_billet', 'oa_membre', 'oa_attente', 'oa_epingle', 'oa_note', 'oa_ajouter', 'oa_pris', 'oa_fermer', 'oa_renommer', 'oa_retirer', 'oa_staff', 'oa_support', 'oa_question', 'oa_info', 'oa_alerte', 'oa_archive'];
const parCleMap = new Map(catalogue.emotes.map(e => [e.cle, e]));
const surPng = clesHistoriques.filter(c => {
  const cle = emojis.cleDe(c) || c;
  const e = parCleMap.get(cle);
  return !e || e.genre !== 'gif';
});
test('clés historiques re-pointées vers les gifs ea_ (plus de PNG dans les cartes)', surPng.length === 0);
if (surPng.length) console.log('     → ' + surPng.join(', '));

// le modal, lui, NE DOIT PAS être habillé (Discord n'affiche pas les custom là)
const { ModalBuilder } = require('discord.js');
const md = new ModalBuilder().setCustomId('x').setTitle('🎫 Ouvrir un ticket');
test('titre de modal NON touché (limite Discord)', md.data.title === '🎫 Ouvrir un ticket');

console.log(`\nemotes-one-assist : ${ok}/${ok + ko} ${ko ? '❌' : '✅'}`);
