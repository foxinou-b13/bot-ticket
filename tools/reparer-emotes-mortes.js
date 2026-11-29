#!/usr/bin/env node
'use strict';
/**
 * tools/reparer-emotes-mortes.js — nettoie les messages DEJA PUBLIés.
 *
 * Deux salissures possibles dans un message, et le script traite les deux :
 *  1. une référence morte « <:oa_membre:1562…> » : l'emote a été renommée ou
 *     recréée, l'ancien id n'existe plus → Discord n'affiche plus l'image mais
 *     le texte brut de la balise. On résout l'ANCIEN nom via la table
 *     d'alias (cleDe) et on remet l'id vivant, en corrigeant au passage le
 *     préfixe a: (gif animé) ou : (png fixe).
 *  2. un émoji unicode resté dans le texte (choisi par un admin dans son
 *     panneau, ou oublié par la table) : on l'habille avec le gif exact,
 *     uniquement si REMPLACEMENTS connaît le symbole.
 *
 *   set -a && . ./.env && set +a
 *   node tools/reparer-emotes-mortes.js --aperu     # liste sans rien toucher
 *   node tools/reparer-emotes-mortes.js            # corrige
 */
const https = require('node:https');
const path = require('node:path');

const TOKEN = (process.env.DISCORD_TOKEN || '').trim();
const APP = process.env.APP_ID || process.env.CLIENT_ID || '1528495720158593074';
const API = 'https://discord.com/api/v10';
const FLAGS_V2 = 1 << 23;
const APERU = process.argv.includes('--aperu');
const emojis = require(path.join(__dirname, '..', 'utils', 'emojis.js'));
if (!TOKEN) { console.error('DISCORD_TOKEN manquant'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

function api(methode, url, corps, tentatives = 4) {
  return new Promise((resolve, reject) => {
    const donnees = corps ? Buffer.from(JSON.stringify(corps)) : null;
    const req = https.request(
      {
        hostname: 'discord.com', path: '/api/v10' + url, method: methode,
        headers: { Authorization: `Bot ${TOKEN}`, ...(donnees ? { 'Content-Type': 'application/json', 'Content-Length': donnees.length } : {}) },
      },
      res => {
        let brut = '';
        res.on('data', d => (brut += d));
        res.on('end', async () => {
          if (res.statusCode === 429 && tentatives > 0) {
            let attente = 2500;
            try { const j = JSON.parse(brut); attente = Math.ceil((j.retry_after || 2) * 1000) + 500; } catch {}
            await sleep(attente);
            return resolve(api(methode, url, corps, tentatives - 1));
          }
          if (res.statusCode >= 400) return resolve({ __http: res.statusCode, __body: brut.slice(0, 200) });
          try { resolve(brut ? JSON.parse(brut) : null); } catch { resolve(brut); }
        });
      }
    );
    req.on('error', reject);
    if (donnees) req.write(donnees);
    req.end();
  });
}
const tableau = r => (Array.isArray(r) ? r : (r && r.items) || []);

(async () => {
  const vivantes = tableau(await api('GET', `/applications/${APP}/emojis`));
  const parNom = new Map(vivantes.map(e => [e.name, e]));
  const vivants = new Set(vivantes.map(e => e.id));
  // L'habillage a besoin des ids courants : on remplit la table du module avec
  // la bibliothèque live, en animant uniquement les vrais gifs (champ « fichier »
  // du catalogue — la réponse API ne dit pas si l'image est animée).
  const catalogue = require(path.join(__dirname, '..', 'assets', 'emotes', 'catalogue.json'));
  const anime = new Map(catalogue.emotes.map(e => [e.cle, /\.gif$/i.test(e.fichier)]));
  for (const e of vivantes) emojis.appEmojis.set(e.name, { id: e.id, anime: anime.get(e.name) === true });

  /** Résout une balise (ancien nom/id) vers une balise vivante, ou null. */
  function resoudreBalise(nom, id) {
    if (vivants.has(id)) return `<${anime.get(nom) ? 'a' : ''}:${nom}:${id}>`;
    const cle = emojis.cleDe(nom);
    const cible = (cle && parNom.get(cle)) || parNom.get(nom);
    if (cible) return `<${anime.get(cle) ? 'a' : ''}:${cle}:${cible.id}>`;
    return null; // introuvable : mieux vaut retirer la balise que laisser du texte brut
  }

  const guildes = tableau(await api('GET', '/users/@me/guilds'));
  let vus = 0, modifies = 0, morts = 0, habilles = 0, supprimes = 0;
  const details = [];
  for (const g of guildes) {
    const salons = tableau(await api('GET', `/guilds/${g.id}/channels`));
    for (const s of salons.filter(x => x.type === 0 || x.type === 5 || x.type === 11)) {
      const msgs = tableau(await api('GET', `/channels/${s.id}/messages?limit=100`));
      for (const m of msgs) {
        if (!m.author || m.author.id !== APP) continue;
        vus++;
        const brut = {};
        if (m.content) brut.content = m.content;
        if (m.embeds && m.embeds.length) brut.embeds = m.embeds;
        if (m.components && m.components.length) brut.components = m.components;
        let nbMorts = 0, nbHabilles = 0;
        const objet = JSON.parse(JSON.stringify(brut));
        // 1) balises dans les chaînes
        const chaine = (str) => {
          let out = String(str).replace(/<a?:([a-zA-Z0-9_]+):(\d+)>/g, (m0, nom, id) => {
            if (vivants.has(id)) return m0;
            nbMorts++;
            const rep = resoudreBalise(nom, id);
            if (rep) return rep;
            supprimes++;
            return '';
          });
          const avant = out;
          out = emojis.habiller(out);
          if (out !== avant) nbHabilles += (out.match(/<a?:ea_[a-z0-9_]+:\d+>/g) || []).length;
          return out;
        };
        // 2) objets emoji des boutons/menus (id dans un champ, pas dans une chaîne)
        const marcher = n => {
          if (typeof n === 'string') return chaine(n);
          if (Array.isArray(n)) return n.map(marcher);
          if (n && typeof n === 'object') {
            if (n.emoji && typeof n.emoji === 'object' && !n.emoji.id && n.emoji.name && emojis.REMPLACEMENTS[n.emoji.name]) {
              // émoji unicode choisi par un admin dans un bouton ou une option de
              // menu : on bascule sur le gif équivalent (même symbole, même sens).
              const cle = emojis.REMPLACEMENTS[n.emoji.name];
              const cible = parNom.get(cle);
              if (cible) {
                n.emoji = { name: cle, id: cible.id, animated: anime.get(cle) === true };
                nbHabilles++;
              }
            } else if (n.emoji && typeof n.emoji === 'object' && n.emoji.id && !vivants.has(String(n.emoji.id))) {
              nbMorts++;
              const cle = emojis.cleDe(n.emoji.name);
              const cible = (cle && parNom.get(cle)) || parNom.get(n.emoji.name);
              if (cible) { n.emoji = { name: cible.name, id: cible.id, animated: anime.get(cible.name) === true }; }
              else { delete n.emoji; supprimes++; }
            } else if (n.emoji && typeof n.emoji === 'string') {
              n.emoji = chaine(n.emoji);
            }
            const sortie = {};
            for (const [k, v] of Object.entries(n)) {
              // un custom_id n'est PAS du texte affiché : c'est l'adresse du
              // bouton (« ticket:ouvrir:xyz »). Y toucher casserait le clic.
              sortie[k] = k === 'custom_id' || k === 'value' ? v : marcher(v);
            }
            return sortie;
          }
          return n;
        };
        const corrige = marcher(objet);
        // Discord ne rend pas le markup <:nom:id> dans les placeholders,
        // libellés/descriptions d'options et boutons. Migre les icônes de tête
        // vers leur vrai champ « emoji » et nettoie les placeholders, sans
        // toucher aux custom_id / values. Corrige aussi les panneaux déjà publiés.
        emojis.habillerPayload(corrige);
        if (JSON.stringify(corrige) === JSON.stringify(brut)) continue;
        morts += nbMorts; habilles += nbHabilles;
        details.push(`${g.name} · #${s.name} · ${m.id} : ${nbMorts} référence(s) morte(s), ${nbHabilles} émoji(s) habillé(s)`);
        if (!APERU) {
          const corps = { ...corrige };
          if (m.flags & FLAGS_V2) corps.flags = FLAGS_V2;
          let r = await api('PATCH', `/channels/${s.id}/messages/${m.id}`, corps);
          if (r && r.__http && corps.embeds) {
            r = await api('PATCH', `/channels/${s.id}/messages/${m.id}`, { ...corps, embeds: undefined, flags: FLAGS_V2 });
          }
          if (r && r.__http) details.push(`  ⚠️ impossible (${r.__http} ${r.__body})`);
          else modifies++;
          await sleep(220);
        }
      }
      await sleep(120);
    }
  }
  console.log(`${APERU ? 'APERU — ' : ''}messages scannés : ${vus} · ${APERU ? 'à corriger' : 'corrigés'} : ${details.filter(d => !d.startsWith('  ')).length} · références mortes : ${morts} · émojis habillés : ${habilles} · balises supprimées : ${supprimes}`);
  details.slice(0, 40).forEach(d => console.log('  ' + d));
})().catch(e => { console.error('FATAL :', e.message); process.exit(1); });
