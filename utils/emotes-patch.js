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
 * Les labels/options de composants et les placeholders passent par des
 * normaliseurs spécifiques : les mentions custom y sont soit déplacées dans
 * le vrai champ `emoji`, soit retirées si Discord ne les rend pas (placeholder).
 * Volontairement non remplacés : titre et champs de formulaire (modals), où les
 * custom emojis ne s'affichent pas; on laisse le texte Unicode lisible.
 */
let dejaApplique = false;

function appliquer() {
  if (dejaApplique) return;
  dejaApplique = true;
  const {
    TextDisplayBuilder, ButtonBuilder, EmbedBuilder, StringSelectMenuOptionBuilder,
    StringSelectMenuBuilder, UserSelectMenuBuilder, RoleSelectMenuBuilder,
    ChannelSelectMenuBuilder, MentionableSelectMenuBuilder,
  } = require('discord.js');
  const { habiller, labelComposant, texteComposant } = require('./emojis');

  const autour = (cls, meth, conv) => {
    if (!cls || !cls.prototype || typeof cls.prototype[meth] !== 'function') return;
    const orig = cls.prototype[meth];
    cls.prototype[meth] = function (v) { return orig.call(this, conv(v, this)); };
  };
  const chaine = v => (typeof v === 'string' ? habiller(v) : v);

  // Cartes v2 (tout le texte affiché des panneaux/réponses)
  autour(TextDisplayBuilder, 'setContent', chaine);
  // Les composants ne parsèment PAS les mentions <:nom:id> dans leurs libellés.
  // Une icône de tête part dans le vrai champ « emoji » du bouton / de l'option.
  autour(ButtonBuilder, 'setEmoji', chaine);
  autour(ButtonBuilder, 'setLabel', labelComposant);
  // Menus déroulants simples (types de tickets, gestion)
  autour(StringSelectMenuOptionBuilder, 'setEmoji', chaine);
  autour(StringSelectMenuOptionBuilder, 'setLabel', labelComposant);
  autour(StringSelectMenuOptionBuilder, 'setDescription', texteComposant);
  // Les placeholders n'ont pas de champ emoji; les mentions y apparaîtraient
  // littéralement. On retire l'icône et garde un texte clair.
  for (const cls of [StringSelectMenuBuilder, UserSelectMenuBuilder, RoleSelectMenuBuilder, ChannelSelectMenuBuilder, MentionableSelectMenuBuilder]) {
    autour(cls, 'setPlaceholder', texteComposant);
  }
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
