// chasse-fantomes.js — scan COMPLET : tout message d'un AUTRE bot contenant des boutons/menus
require('fs');
(async () => {
  const H = { Authorization: 'Bot ' + process.env.DISCORD_TOKEN };
  const API = 'https://discord.com/api/v10';
  const moi = process.env.CLIENT_ID;
  const supprimer = process.argv.includes('--tuer');
  const guilds = await (await fetch(API + '/users/@me/guilds', { headers: H })).json();
  let trouves = 0;
  for (const g of guilds) {
    const chans = await (await fetch(API + '/guilds/' + g.id + '/channels', { headers: H })).json();
    if (!Array.isArray(chans)) continue;
    for (const c of chans) {
      if (![0, 4, 5].includes(c.type)) continue;
      const msgs = await (await fetch(API + '/channels/' + c.id + '/messages?limit=100', { headers: H })).json();
      if (!Array.isArray(msgs)) continue;
      for (const m of msgs) {
        if (!m.author || !m.author.bot || m.author.id === moi) continue;
        const compos = JSON.stringify(m.components || []);
        if (!compos.includes('"type":2') && !compos.includes('"type":3')) continue;
        if (!/ticket|ouvrir/i.test((m.content || '') + JSON.stringify(m.embeds || []))) continue;
        trouves += 1;
        const entete = '[fantôme] « ' + g.name + ' » · #' + (c.name || 'mp') + ' · bot ' + m.author.username + ' (id ' + m.author.id + ') · msg ' + m.id;
        if (supprimer) {
          const r = await fetch(API + '/channels/' + c.id + '/messages/' + m.id, { method: 'DELETE', headers: H });
          console.log(entete + (r.status === 204 ? ' → SUPPRIMÉ ✅' : ' → échec HTTP ' + r.status));
        } else {
          console.log(entete + ' (en lecture seule — ajouter --tuer pour supprimer)');
        }
      }
    }
    // Optimus Prime est-il toujours membre du serveur ?
    const r = await fetch(API + '/guilds/' + g.id + '/members/1537443352281088000', { headers: H });
    if (r.status === 200) {
      const mb = await r.json();
      console.log('ℹ️ Optimus Prime est ENCORE sur « ' + g.name + ' » (pseudo : ' + (mb.nick || mb.user.username) + ')');
    }
  }
  console.log('── ' + trouves + ' panneau(x) fantôme(s) ' + (supprimer ? 'traité(s)' : 'repéré(s)') + ' ──');
})().catch(e => { console.error('⚠️', e.message); process.exit(1); });
