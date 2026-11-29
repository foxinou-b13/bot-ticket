/**
 * utils/emotes-patch.js — Un seul point de branchement pour remplacer
 * automatiquement les émojis standard par les gif « ea_ » de One Assist.
 *
 * On entoure les méthodes des builders discord.js par lesquelles TOUT le
 * texte du bot passe (cartes v2, embeds, boutons, options de menus) :
 * chaque chaîne écrite dans un message est « habillée » à la volée.
 * Rien n'est modifié dans les 500 lignes de handlers — et si la synchro des
 * emojis d'application n'est pas faite, le texte d'origine passe tel quel.
 *
 * Volontairement NON patchés : titres de formulaires (modals), labels et
 * placeholders de champs de texte — Discord n'y affiche PAS les emojis
 * custom et afficherait du texte brut « <a:ea_x:123> ». C'est une limite de
 * la plateforme.
 */
let dejaApplique = false;

function appliquer() {
  if (dejaApplique) return;
  dejaApplique = true;
  const { TextDisplayBuilder, ButtonBuilder, EmbedBuilder, StringSelectMenuOptionBuilder } = require('discord.js');
  const { habiller } = require('./emojis');

  const autour = (cls, meth, conv) => {
    if (!cls || !cls.prototype || typeof cls.prototype[meth] !== 'function') return;
    const orig = cls.prototype[meth];
    cls.prototype[meth] = function (v) { return orig.call(this, conv(v)); };
  };
  const chaine = v => (typeof v === 'string' ? habiller(v) : v);

  // Cartes v2 (tout le texte affiché des panneaux/réponses)
  autour(TextDisplayBuilder, 'setContent', chaine);
  // Boutons des panneaux et des cartes
  autour(ButtonBuilder, 'setEmoji', chaine);
  autour(ButtonBuilder, 'setLabel', chaine);
  // Menus déroulants simples (types de tickets, gestion)
  autour(StringSelectMenuOptionBuilder, 'setEmoji', chaine);
  autour(StringSelectMenuOptionBuilder, 'setLabel', chaine);
  // Embeds classiques (cartes de ticket, transcriptions, DM)
  autour(EmbedBuilder, 'setTitle', chaine);
  autour(EmbedBuilder, 'setDescription', chaine);
  autour(EmbedBuilder, 'setFooter', v => (v && typeof v.text === 'string' ? { ...v, text: habiller(v.text) } : v));
  const origAddFields = EmbedBuilder.prototype.addFields;
  if (typeof origAddFields === 'function') {
    EmbedBuilder.prototype.addFields = function (...champs) {
      const liste = (champs.length === 1 && Array.isArray(champs[0]) ? champs[0] : champs)
        .map(f => (f && typeof f === 'object'
          ? { ...f, name: chaine(f.name), value: chaine(f.value) }
          : f));
      return origAddFields.call(this, ...liste);
    };
  }
}

module.exports = { appliquer };
