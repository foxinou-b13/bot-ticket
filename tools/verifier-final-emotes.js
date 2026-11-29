'use strict';
/**
 * Vérification finale des 38 derniers messages One Assist, après l'échange.
 * Parcourt les payloads publiés (contenu, embeds, cartes v2 et composants),
 * sans compter les champs techniques/IDs comme du texte visible.
 *
 *   node tools/verifier-final-emotes.js
 */
const APP = '1528495720158593074';
const BASE = 'https://discord.com/api/v10';
const TOKEN = process.env.DISCORD_TOKEN;
if (!TOKEN) { console.error('DISCORD_TOKEN absent'); process.exit(2); }
const headers = { Authorization: `Bot ${TOKEN}` };
const REFS = /<a?:([a-z0-9_]+):(\d+)>/g;
const ORPHELINS = /(?<![<a]):([a-z][a-z0-9_]{2,39}):(?!\d)/g;
const UNICODE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu;
const TECHNIQUE = new Set(['custom_id', 'value', 'url', 'type', 'style', 'id', 'flags', 'allowed_mentions']);

async function lire(url) {
  const r = await fetch(BASE + url, { headers });
  const t = await r.text();
  if (!r.ok) throw new Error(`Discord ${r.status} pour ${url}: ${t.slice(0, 160)}`);
  return JSON.parse(t);
}
function valeursVisibles(n, sortie = []) {
  if (typeof n === 'string') { sortie.push(n); return sortie; }
  if (Array.isArray(n)) { for (const x of n) valeursVisibles(x, sortie); return sortie; }
  if (n && typeof n === 'object') {
    for (const [k, v] of Object.entries(n)) if (!TECHNIQUE.has(k)) valeursVisibles(v, sortie);
  }
  return sortie;
}

(async () => {
  const [bibliotheque, guildes] = await Promise.all([
    lire(`/applications/${APP}/emojis`),
    lire('/users/@me/guilds'),
  ]);
  const vivants = new Set((bibliotheque.items || bibliotheque).map(e => e.id));
  let messages = 0, refs = 0, idsMorts = 0, balisesOrphelines = 0;
  const unicode = new Map(), exemples = [];
  for (const g of guildes.items || guildes) {
    const channels = await lire(`/guilds/${g.id}/channels`);
    for (const c of channels.items || channels) {
      if (c.type !== 0) continue;
      const list = await lire(`/channels/${c.id}/messages?limit=100`);
      for (const m of list.items || list) {
        if (m.author?.id !== APP) continue;
        messages++;
        const visibles = valeursVisibles({ content: m.content || '', embeds: m.embeds || [], components: m.components || [] });
        for (const texte of visibles) {
          for (const x of texte.matchAll(REFS)) {
            refs++;
            if (!vivants.has(x[2])) { idsMorts++; exemples.push(`${c.name}: <${x[1]}:${x[2]}>`); }
          }
          for (const x of texte.matchAll(ORPHELINS)) {
            balisesOrphelines++;
            exemples.push(`${c.name}: balise sans ID :${x[1]}:`);
          }
          for (const x of texte.matchAll(UNICODE)) unicode.set(x[0], (unicode.get(x[0]) || 0) + 1);
        }
      }
    }
  }
  console.log(`messages One Assist audités : ${messages}`);
  console.log(`balises d'emote : ${refs} · IDs morts : ${idsMorts} · « :nom: » orphelins : ${balisesOrphelines}`);
  console.log('unicode encore affiché (exceptions décidées) :', unicode.size ? [...unicode].map(([e, n]) => `${e}×${n}`).join('  ') : 'aucun');
  if (exemples.length) console.log('exemples :\n' + [...new Set(exemples)].slice(0, 12).map(x => '  · ' + x).join('\n'));
  const ko = idsMorts + balisesOrphelines;
  console.log(ko ? `ÉCHEC — ${ko} référence(s) à réparer ❌` : 'CDN et balises publiées cohérents ✅');
  process.exitCode = ko ? 1 : 0;
})().catch(e => { console.error('ÉCHEC du scan :', e.message); process.exitCode = 2; });
