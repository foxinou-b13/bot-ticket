// scan-fantomes.js — cherche les panneaux de tickets orphelins (vieux bots morts)

(async () => {
  const H = { Authorization: 'Bot ' + process.env.DISCORD_TOKEN };
  const API = 'https://discord.com/api/v10';
  const moi = process.env.CLIENT_ID;
  const guilds = await (await fetch(API + '/users/@me/guilds', { headers: H })).json();
  let vus = 0;
  for (const g of guilds) {
    const chans = await (await fetch(API + '/guilds/' + g.id + '/channels', { headers: H })).json();
    if (!Array.isArray(chans)) continue;
    for (const c of chans) {
      if (!c.name || !/ticket|panneau|accueil|ouvre/i.test(c.name)) continue;
      if (c.type !== 0 && c.type !== 5 && c.type !== 4) continue;
      const msgs = await (await fetch(API + '/channels/' + c.id + '/messages?limit=50', { headers: H })).json();
      if (!Array.isArray(msgs)) continue;
      for (const m of msgs) {
        if (!m.author || !m.author.bot) continue;
        const compos = JSON.stringify(m.components || []);
        const aDesBoutons = compos.includes('"type":2');
        const aDesMenus = compos.includes('"type":3');
        if (!aDesBoutons && !aDesMenus) continue;
        vus += 1;
        const qui = m.author.id === moi ? 'ONE ASSIST (le bon bot)' : 'FANTOME (autre bot, id ' + m.author.id + ')';
        console.log('serveur « ' + g.name + ' » · #' + c.name + ' · panneau de ' + m.author.username + ' → ' + qui + ' · message ' + m.id);
      }
    }
  }
  console.log('── scan terminé · ' + vus + ' message(s) à boutons/menus trouvés ──');
})().catch(e => { console.error('⚠️', e.message); process.exit(1); });
