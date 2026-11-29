/**
 * audit-panneaux-live.js — Compare les composants RÉELLEMENT en ligne sur
 * Discord (toutes guildes, messages avec boutons/menus d'un bot) avec le
 * routage du code de One Assist. Lecture seule stricte.
 *
 * Pour chaque custom_id trouvé en ligne :
 *   - s'il appartient à One Assist (auteur = notre bot) → doit être traité
 *     par ticketHandler (on vérifie le préfixe dans le code source).
 *   - s'il appartient à un AUTRE bot → One Assist ne le recevra JAMAIS
 *     (Discord route l'interaction vers l'auteur du message) — c'est la
 *     preuve mécanique, pas une théorie.
 */
const fs = require('node:fs');
const path = require('node:path');
const TOKEN = process.env.DISCORD_TOKEN || process.env.DISCORD_BOT_TOKEN;
if (!TOKEN) { console.error('Pas de token dans l\'environnement (charger .env avant).'); process.exit(1); }
const API = 'https://discord.com/api/v10';

async function get(url) {
  const r = await fetch(API + url, { headers: { Authorization: `Bot ${TOKEN}` } });
  if (r.status === 403 || r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status} sur ${url}`);
  return r.json();
}

function customIds(components, out = []) {
  for (const c of components || []) {
    if (c.custom_id) out.push(c.custom_id);
    if (c.components) customIds(c.components, out);
    if (c.accessory && c.accessory.custom_id) out.push(c.accessory.custom_id);
  }
  return out;
}

(async () => {
  const moi = await get('/users/@me');
  console.log(`Bot vérifié : ${moi.username} (id ${moi.id})\n`);
  const guildes = await get('/users/@me/guilds');
  const source = fs.readFileSync(path.join(__dirname, 'handlers/ticketHandler.js'), 'utf8')
    + fs.readFileSync(path.join(__dirname, 'utils/panneaux.js'), 'utf8')
    + fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
  let total = 0, nosBoutons = 0, introuvables = [], etrangers = [];
  for (const g of guildes) {
    const salons = (await get(`/guilds/${g.id}/channels`)) || [];
    for (const s of salons) {
      if (s.type !== 0) continue;
      const msgs = (await get(`/channels/${s.id}/messages?limit=100`)) || [];
      for (const m of msgs) {
        if (!m.components || !m.components.length) continue;
        const ids = customIds(m.components);
        if (!ids.length) continue;
        total += 1;
        const estNous = m.author && m.author.id === moi.id;
        if (estNous) {
          nosBoutons += 1;
          for (const id of ids) {
            const prefix = id.split(':').slice(0, 2).join(':');
            const traite = source.includes(id) || source.includes(`'${prefix}'`) || source.includes(`"${prefix}"`)
              || [...source.matchAll(/'(tkt[a-z]*:[^']*)'/g)].some(x => id.startsWith(x[1].slice(0, -1)) || id === x[1]);
            if (!traite) introuvables.push(`${g.name} #${s.name} msg ${m.id} → custom_id NON vu dans le code : ${id}`);
          }
          console.log(`  ✅ NOUS : guilde « ${g.name} » #${s.name} msg ${m.id} — ${ids.length} composant(s) : ${ids.slice(0, 4).map(i => i.length > 28 ? i.slice(0, 28) + '…' : i).join(', ')}${ids.length > 4 ? ` +${ids.length - 4}` : ''}`);
        } else {
          etrangers.push({ guilde: g.name, salon: s.name, msg: m.id, auteur: `${m.author ? m.author.username : '?'} (${m.author ? m.author.id : '?'})`, ids });
        }
      }
    }
  }
  console.log(`\nMessages avec composants vus : ${total} — dont publiés par One Assist : ${nosBoutons}`);
  if (introuvables.length) { console.log('BOUTONS DE NOUS NON ROUTÉS :'); for (const l of introuvables) console.log('  ❌ ' + l); process.exitCode = 1; }
  else console.log('Tous nos boutons/menus en ligne sont traités par le code ✅');
  if (etrangers.length) {
    console.log('\nAutres bots avec des boutons dans les mêmes salons (Discord les route vers EUX, jamais vers nous) :');
    for (const e of etrangers) console.log(`  ⚠️  « ${e.guilde} » #${e.salon} msg ${e.msg} par ${e.auteur} — ${e.ids.length} composant(s) [${e.ids.slice(0, 3).join(', ')}${e.ids.length > 3 ? '…' : ''}]`);
  } else console.log('\nAucun panneau étranger à composants dans les 100 derniers messages des salons ✅');
})().catch(e => { console.error('ERREUR AUDIT :', e.message); process.exit(1); });
