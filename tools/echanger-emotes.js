#!/usr/bin/env node
'use strict';
/**
 * tools/echanger-emotes.js — remplace les emotes de la bibliotheque
 * d'APPLICATION par les fichiers du depot, PUIS re-aligne les messages deja
 * publies sur les nouveaux ids.
 *
 * Pourquoi recreer (delete + create) et non PATCH : une URL d'emoji est
 * immuable. Le CDN repond « cache-control: public, max-age=31536000 » — un
 * fichier change sous le MEME id continue d'etre servi dans sa version
 * d'origine pendant un an (verifie le 2026-11-09 : le PATCH passait en 200,
 * le CDN servait toujours l'ancienne image 107x52). Nouvel id = nouvelle URL =
 * image fraiche. Le prix a payer : les messages publies reference l'ancien id,
 * d'ou la deuxieme partie du script qui reecrit les ids dans chaque message.
 *
 *   set -a && . ./.env && set +a
 *   node tools/echanger-emotes.js                # les 363 emotes + re-alignement
 *   node tools/echanger-emotes.js --cles=ea_ticket,ea_minus
 *   node tools/echanger-emotes.js --sans-messages
 *   node tools/echanger-emotes.js --verifier     # compare depot/CDN, ne touche rien
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { execFileSync } = require('node:child_process');

const TOKEN = (process.env.DISCORD_TOKEN || '').trim();
const APP = process.env.APP_ID || process.env.CLIENT_ID || '1528495720158593074';
const API = 'https://discord.com/api/v10';
const SANTE = process.env.SANTE_URL || 'https://bot-ticket-xkdf.onrender.com';
const RACINE = path.resolve(__dirname, '..');
const DEPOT = path.join(RACINE, 'assets', 'emotes');
const FLAGS_V2 = 1 << 23;

const args = process.argv.slice(2);
const FILTRE = (args.find(a => a.startsWith('--cles=')) || '').split('=')[1];
const SANS_MESSAGES = args.includes('--sans-messages');
const VERIF = args.includes('--verifier');
const LISTE = FILTRE ? FILTRE.split(',').map(s => s.trim()).filter(Boolean) : null;

if (!TOKEN && !VERIF) {
  console.error('DISCORD_TOKEN manquant — lancer : set -a && . ./.env && set +a && node tools/echanger-emotes.js');
  process.exit(1);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function api(methode, url, corps, tentatives = 4) {
  return new Promise((resolve, reject) => {
    const donnees = corps ? Buffer.from(JSON.stringify(corps)) : null;
    const req = https.request(
      {
        hostname: 'discord.com',
        path: '/api/v10' + url,
        method: methode,
        headers: {
          Authorization: `Bot ${TOKEN}`,
          ...(donnees ? { 'Content-Type': 'application/json', 'Content-Length': donnees.length } : {}),
        },
      },
      res => {
        let brut = '';
        res.on('data', d => (brut += d));
        res.on('end', async () => {
          if (res.statusCode === 429 && tentatives > 0) {
            let attente = 2500;
            try {
              const j = JSON.parse(brut);
              attente = Math.ceil((j.retry_after || (j.retry_after_ms || 2000) / 1000) * 1000) + 500;
            } catch {}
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
const mime = f => (/\.png$/i.test(f) ? 'png' : 'gif');
const lire = f => fs.readFileSync(path.join(DEPOT, f)).toString('base64');

/** Remplace `<a?:nom:ancien>` par le nouvel id, dans toute l'arborescence. */
function reAligner(noeud, ids, stats) {
  if (typeof noeud === 'string') {
    let out = noeud;
    for (const [nom, pair] of ids) {
      if (!pair.old || !pair.neuve || !out.includes(`:${pair.old}>`)) continue;
      out = out.split(`<:${nom}:${pair.old}>`).join(`<:${nom}:${pair.neuve}>`);
      out = out.split(`<a:${nom}:${pair.old}>`).join(`<a:${nom}:${pair.neuve}>`);
    }
    if (out !== noeud) stats.refs++;
    return out;
  }
  if (Array.isArray(noeud)) return noeud.map(x => reAligner(x, ids, stats));
  if (noeud && typeof noeud === 'object') {
    const copie = {};
    for (const [k, v] of Object.entries(noeud)) {
      // un emoji de bouton/menu : l'id est un champ, pas une chaîne
      if ((k === 'id' || k === 'emoji_id') && typeof v === 'string') {
        for (const [, pair] of ids) if (pair.old === v) { copie[k] = pair.neuve; stats.refs++; }
        continue;
      }
      if ((k === 'name' || k === 'emoji_name') && typeof v === 'string' && ids.has(v)) {
        copie[k] = v;
        continue;
      }
      copie[k] = reAligner(v, ids, stats);
    }
    return copie;
  }
  return noeud;
}

(async () => {
  const catalogue = JSON.parse(fs.readFileSync(path.join(DEPOT, 'catalogue.json'), 'utf8'));
  const cibles = catalogue.emotes.filter(e => (!LISTE || LISTE.includes(e.cle)) && fs.existsSync(path.join(DEPOT, e.fichier)));
  const vivantesAvant = tableau(await api('GET', `/applications/${APP}/emojis`));
  const parNomAvant = new Map(vivantesAvant.map(e => [e.name, e]));
  console.log(`bibliothèque live : ${vivantesAvant.length} · à traiter : ${cibles.length} · mode : ${VERIF ? 'contrôle seul' : SANS_MESSAGES ? 'emotes seules' : 'emotes + messages'}`);

  if (VERIF) {
    let ok = 0, ko = [];
    for (const e of cibles) {
      const viv = parNomAvant.get(e.cle);
      if (!viv) { ko.push(`${e.cle} absente`); continue; }
      const brut = await new Promise(res => https.get(`https://cdn.discordapp.com/emojis/${viv.id}.${mime(e.fichier)}?v=${Date.now()}`, r => { const m = []; r.on('data', d => m.push(d)); r.on('end', () => res(Buffer.concat(m))); }).on('error', () => res(null)));
      if (!brut) { ko.push(`${e.cle} illisible`); continue; }
      const chemin = '/tmp/verif-' + e.cle + '.' + mime(e.fichier);
      fs.writeFileSync(chemin, brut);
      // %wx%h = taille de la IMAGE (les gifs Discord sont optimisés frame par
      // frame) ; %Wx%H = toile logique du GIF, la seule qui compte pour Discord.
      const cadre = execFileSync('magick', ['identify', '-format', '%Wx%H', chemin + '[0]'], { encoding: 'utf8' });
      const dessin = execFileSync('magick', [chemin, '-coalesce', '-alpha', 'extract', '-evaluate-sequence', 'max', '-fuzz', '5%', '-trim', '-format', '%wx%h', 'info:'], { encoding: 'utf8' });
      const [dl, dh] = (dessin || '0x0').split('x').map(Number);
      const ratio = Math.max(dl || 0, dh || 0) / 128;
      if (cadre === '128x128' && ratio >= 0.9) ok++;
      else ko.push(`${e.cle} (cadre ${cadre}, dessin ${dessin} = ${Math.round(ratio * 100)} %)`);
      if ((ok + ko.length) % 40 === 0) process.stdout.write(`  ${ok + ko.length}/${cibles.length}\r`);
      await sleep(45);
    }
    console.log(`\nCDN conforme (cadre 128², dessin ≥ 90 %) : ${ok}/${cibles.length} · ${ko.length} souci(s)${ko.length ? ' :\n  ' + ko.slice(0, 12).join('\n  ') : ' ✅'}`);
    return;
  }

  // ── 1. suppression puis recréation (ids neufs → URLs neuves) ──
  const ids = new Map();
  let erreurs = [];
  let suppr = 0;
  for (const e of cibles) {
    const viv = parNomAvant.get(e.cle);
    if (!viv) continue;
    const r = await api('DELETE', `/applications/${APP}/emojis/${viv.id}?reason=${encodeURIComponent('Gabarit pleine taille One Assist')}`);
    if (r && r.__http) erreurs.push(`delete ${e.cle} → ${r.__http}`);
    else { suppr++; ids.set(e.cle, { old: viv.id, neuve: null }); }
    await sleep(120);
  }
  console.log(`supprimées : ${suppr}/${cibles.filter(e => parNomAvant.has(e.cle)).length}`);

  let crees = 0;
  for (const e of cibles) {
    const r = await api('POST', `/applications/${APP}/emojis`, {
      name: e.cle,
      image: `data:image/${mime(e.fichier)};base64,${lire(e.fichier)}`,
      reason: 'Gabarit pleine taille One Assist',
    });
    if (r && r.__http) { erreurs.push(`create ${e.cle} → ${r.__http} ${r.__body}`); continue; }
    const pair = ids.get(e.cle) || { old: null };
    pair.neuve = r.id;
    ids.set(e.cle, pair);
    crees++;
    if (crees % 25 === 0) process.stdout.write(`  création ${crees}/${cibles.length}\r`);
    await sleep(160);
  }
  console.log(`\ncréées : ${crees}/${cibles.length}${erreurs.length ? ' · erreurs : ' + erreurs.slice(0, 6).join(' | ') : ' · 0 erreur'}`);

  // ── 2. le bot recharge sa table ──
  try {
    const r = await fetch(`${SANTE}/emotes/recharger`).then(x => x.text());
    console.log('/emotes/recharger →', r);
  } catch (e) { console.log('/emotes/recharger indisponible :', e.message); }

  if (SANS_MESSAGES) { bilans(0, 0, 0, ids, erreurs); return; }

  // ── 3. ré-alignement des messages déjà publiés ──
  const guildes = tableau(await api('GET', '/users/@me/guilds'));
  let vus = 0, modifies = 0, refs = 0, refus = [];
  for (const g of guildes) {
    const salons = tableau(await api('GET', `/guilds/${g.id}/channels`));
    for (const s of salons.filter(x => x.type === 0 || x.type === 5 || x.type === 11)) {
      let curseur = undefined;
      for (let page = 0; page < 5; page++) {
        const url = `/channels/${s.id}/messages?limit=100${curseur ? `&before=${curseur}` : ''}`;
        const msgs = tableau(await api('GET', url));
        if (!msgs.length) break;
        for (const m of msgs) {
          if (!m.author || m.author.id !== APP) continue;
          vus++;
          const brut = {};
          if (m.content) brut.content = m.content;
          if (m.embeds && m.embeds.length) brut.embeds = m.embeds;
          if (m.components && m.components.length) brut.components = m.components;
          const src = JSON.stringify(brut);
          const stats = { refs: 0 };
          const apres = reAligner(brut, ids, stats);
          if (!stats.refs) continue;
          if (m.flags & FLAGS_V2) apres.flags = FLAGS_V2;
          const r = await api('PATCH', `/channels/${s.id}/messages/${m.id}`, apres);
          if (r && r.__http) {
            // les cartes v2 (IsComponentsV2) n'acceptent pas « embeds » : on
            // retente une première fois avec le drapeau, puis sans les embeds.
            const variantes = [{ ...apres, flags: FLAGS_V2 }];
            if (apres.embeds) variantes.push({ ...apres, flags: FLAGS_V2, embeds: undefined });
            let remis = false;
            for (const v of variantes) {
              const r2 = await api('PATCH', `/channels/${s.id}/messages/${m.id}`, v);
              if (!(r2 && r2.__http)) { remis = true; break; }
              refus.slice(-0);
            }
            if (!remis) { refus.push(`${m.id} (${r.__http}) dans #${s.name}`); continue; }
          }
          modifies++;
          refs += stats.refs;
          await sleep(220);
        }
        curseur = msgs[msgs.length - 1].id;
        if (msgs.length < 100) break;
      }
      await sleep(120);
    }
  }
  bilans(modifies, refs, vus, ids, erreurs, refus);
})().catch(e => { console.error('FATAL :', e.message); process.exit(1); });

function bilans(modifies, refs, vus, ids, erreurs, refus = []) {
  const remplaces = [...ids.values()].filter(v => v.old && v.neuve).length;
  console.log(`\nemotes remplacées (ids neufs) : ${remplaces} · messages scannés : ${vus} · messages réalignés : ${modifies} · références corrigées : ${refs}`);
  if (refus.length) console.log(`⚠️ ${refus.length} message(s) non modifiables : ${refus.slice(0, 6).join(', ')}`);
  if (erreurs.length) console.log(`⚠️ ${erreurs.length} erreur(s) au total — détails plus haut`);
}
