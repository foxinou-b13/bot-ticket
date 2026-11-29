'use strict';
/** Scan read-only des champs de composants One Assist; ne publie rien. */
const T = process.env.DISCORD_TOKEN;
if (!T) throw new Error('DISCORD_TOKEN absent');
const APP = '1528495720158593074';
const BASE = 'https://discord.com/api/v10';
const H = { Authorization: `Bot ${T}` };
async function get(p) { const r = await fetch(BASE + p, { headers: H }); const t = await r.text(); if (!r.ok) throw Error(`${r.status} ${p} ${t.slice(0,120)}`); return JSON.parse(t); }
(async () => {
 const guilds = await get('/users/@me/guilds');
 const rows = [];
 let nbMessages = 0;
 for (const g of guilds.items || guilds) {
  const channels = await get(`/guilds/${g.id}/channels`);
  for (const ch of channels.items || channels) {
   if (ch.type !== 0) continue;
   const messages = await get(`/channels/${ch.id}/messages?limit=100`);
   for (const m of messages.items || messages) {
    if (m.author?.id !== APP) continue;
    nbMessages++;
    const walk = (n, p='') => {
     if (Array.isArray(n)) return n.forEach((v,i)=>walk(v,`${p}[${i}]`));
     if (!n || typeof n !== 'object') return;
     for (const [k,v] of Object.entries(n)) {
      const option = Object.prototype.hasOwnProperty.call(n, 'value') && typeof n.label === 'string';
      const composantTexte = typeof n.custom_id === 'string' || option;
      const nonRendu = (k === 'placeholder' && composantTexte)
        || (k === 'label' && composantTexte)
        || (k === 'description' && option);
      if (nonRendu && typeof v === 'string' && /<(?:a)?:[a-z0-9_]+:\d+>/.test(v)) rows.push({g:g.name,c:ch.name,m:m.id,p:`${p}.${k}`,v:v.slice(0,130)});
      else if (v && typeof v === 'object') walk(v,`${p}.${k}`);
     }
    };
    walk(m.components || [],'components');
   }
  }
 }
 console.log(`messages One Assist examinés: ${nbMessages} · champs de composants à risque: ${rows.length}`);
 for (const r of rows) console.log(`${r.g} #${r.c} ${r.m} ${r.p} = ${JSON.stringify(r.v)}`);
})().catch(e=>{console.error(e.message);process.exitCode=1});
