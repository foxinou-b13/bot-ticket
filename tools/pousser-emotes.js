#!/usr/bin/env node
'use strict';
/**
 * tools/pousser-emotes.js — envoie les fichiers de assets/emotes/ dans la
 * bibliotheque d'emojis d'APPLICATION Discord, sans changer les ids.
 *
 * PATCH (et non delete+create) : l'id reste le meme, donc TOUS les messages
 * deja publies qui reference `<a:ea_ticket:…>` se remettent a la nouvelle
 * taille tout seuls, sans recrire un seul message.
 *
 *   set -a && . ./.env && set +a
 *   node tools/pousser-emotes.js --secousse=350
 *   node tools/pousser-emotes.js --cle=ea_ticket     # une seule emote
 *   node tools/pousser-emotes.js --verifier          # ne pousse rien, compare
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

const TOKEN = (process.env.DISCORD_TOKEN || '').trim();
const APP = process.env.CLIENT_ID_APP || process.env.CLIENT_ID || '1528495720158593074';
const API = 'https://discord.com/api/v10';
const RACINE = path.resolve(__dirname, '..');
const DEPOT = path.join(RACINE, 'assets', 'emotes');
const args = process.argv.slice(2);
const SEULE = (args.find(a => a.startsWith('--cle=')) || '').split('=')[1] || null;
const VERIF = args.includes('--verifier');
const SECousse = Number((args.find(a => a.startsWith('--secousse=')) || '').split('=')[1] || 350);

if (!TOKEN) {
  console.error('DISCORD_TOKEN manquant — lancer : set -a && . ./.env && set +a && node tools/pousser-emotes.js');
  process.exit(1);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function requete(methode, url, corps, tentatives = 4) {
  return new Promise((resolve, reject) => {
    const u = new URL(API + url);
    const donnees = corps ? Buffer.from(JSON.stringify(corps)) : null;
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: methode,
        headers: {
          Authorization: `Bot ${TOKEN}`,
          'User-Agent': 'One Assist (rechargement des emotes)',
          ...(donnees ? { 'Content-Type': 'application/json', 'Content-Length': donnees.length } : {}),
        },
      },
      res => {
        let brut = '';
        res.on('data', d => (brut += d));
        res.on('end', async () => {
          if (res.statusCode === 429 && tentatives > 0) {
            let attente = 2000;
            try {
              const j = JSON.parse(brut);
              attente = Math.ceil((j.retry_after || j.max_retries_after || 2) * 1000) + 250;
            } catch {}
            await sleep(attente);
            return resolve(requete(methode, url, corps, tentatives - 1));
          }
          if (res.statusCode >= 400) return reject(new Error(`${res.statusCode} ${brut.slice(0, 160)}`));
          try { resolve(brut ? JSON.parse(brut) : null); } catch { resolve(brut); }
        });
      }
    );
    req.on('error', reject);
    if (donnees) req.write(donnees);
    req.end();
  });
}

function telecharger(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'One Assist (controle)' } }, res => {
        if (res.statusCode >= 300 && res.headers.location) return resolve(telecharger(res.headers.location));
        if (res.statusCode !== 200) { res.resume(); return reject(new Error('CDN ' + res.statusCode)); }
        const morceaux = [];
        res.on('data', d => morceaux.push(d));
        res.on('end', () => resolve(Buffer.concat(morceaux)));
      })
      .on('error', reject);
  });
}

(async () => {
  const catalogue = JSON.parse(fs.readFileSync(path.join(DEPOT, 'catalogue.json'), 'utf8'));
  const reponse = await requete('GET', `/applications/${APP}/emojis`);
  const vivantes = Array.isArray(reponse) ? reponse : reponse.items || [];
  const parNom = new Map(vivantes.map(e => [e.name, e]));
  console.log(`bibliothèque live : ${vivantes.length} emotes · catalogue : ${catalogue.emotes.length}`);

  const liste = catalogue.emotes.filter(e => (!SEULE || e.cle === SEULE) && fs.existsSync(path.join(DEPOT, e.fichier)));
  let poussees = 0, identiques = 0, absentes = 0, erreurs = [];
  for (const e of liste) {
    const vivante = parNom.get(e.cle);
    const octets = fs.readFileSync(path.join(DEPOT, e.fichier));
    if (!vivante) {
      if (VERIF) { absentes++; continue; }
      try {
        await requete('POST', `/applications/${APP}/emojis`, {
          name: e.cle, image: `data:image/${/\.png$/i.test(e.fichier) ? 'png' : 'gif'};base64,${octets.toString('base64')}`,
          reason: 'Gabarit pleine taille One Assist',
        });
        poussees++;
      } catch (err) { erreurs.push(`${e.cle} (création) : ${err.message}`); }
      await sleep(SECousse);
      continue;
    }
    // On compare le poids du fichier servi par le CDN avec celui du dépôt :
    // tant qu'il ne correspond pas, on repousse (le CDN peut être en retard).
    let tailleCDN = null;
    try { tailleCDN = (await telecharger(`https://cdn.discordapp.com/emojis/${vivante.id}.${/\.png$/i.test(e.fichier) ? 'png' : 'gif'}?v=${Date.now()}`)).length; } catch {}
    if (VERIF || (tailleCDN !== null && Math.abs(tailleCDN - octets.length) <= 64)) { identiques++; continue; }
    try {
      await requete('PATCH', `/applications/${APP}/emojis/${vivante.id}`, {
        name: e.cle, image: `data:image/${/\.png$/i.test(e.fichier) ? 'png' : 'gif'};base64,${octets.toString('base64')}`,
        reason: 'Gabarit pleine taille One Assist',
      });
      poussees++;
    } catch (err) { erreurs.push(`${e.cle} : ${err.message}`); }
    await sleep(SECousse);
  }
  console.log(`\némotes poussées : ${poussees} · déjà conformes : ${identiques}${absentes ? ` · absentes de la bibliothèque : ${absentes}` : ''}`);
  if (erreurs.length) console.log(`⚠️ ${erreurs.length} erreur(s) :\n  ` + erreurs.slice(0, 12).join('\n  '));

  const reponseApres = await requete('GET', `/applications/${APP}/emojis`);
  const apres = Array.isArray(reponseApres) ? reponseApres : reponseApres.items || [];
  console.log(`bibliothèque après opération : ${apres.length} emotes · ids inchangés : ${apres.every(x => parNom.get(x.name)?.id === x.id) ? 'oui ✅' : 'NON ⚠️'}`);

  // ── preuve finale : ce que le CDN sert réellement, mesuré ──
  const echant = (SEULE ? liste : ['ea_ticket', 'ea_minus', 'ea_lock', 'ea_check', 'ea_cross', 'ea_warning', 'ea_users', 'ea_gear', 'oa_ticket_ouvert', 'oa_comu_pouce'].map(c => liste.find(e => e.cle === c)).filter(Boolean));
  console.log('\ncontrôle sur le CDN (cadre 128² et dessin ≥ 90 %) :');
  const { execFileSync } = require('node:child_process');
  for (const e of echant) {
    const vivante = apres.find(x => x.name === e.cle);
    if (!vivante) { console.log(`  ${e.cle} : ABSENTE`); continue; }
    let taille = 0, boite = '?';
    try {
      const brut = await telecharger(`https://cdn.discordapp.com/emojis/${vivante.id}.${/\.png$/i.test(e.fichier) ? 'png' : 'gif'}?v=${Date.now()}`);
      taille = brut.length;
      fs.writeFileSync('/tmp/cdn-' + e.cle + '.' + (/\.png$/i.test(e.fichier) ? 'png' : 'gif'), brut);
      boite = execFileSync('magick', ['/tmp/cdn-' + e.cle + '.' + (/\.png$/i.test(e.fichier) ? 'png' : 'gif'), '-coalesce', '-alpha', 'extract', '-evaluate-sequence', 'max', '-fuzz', '5%', '-trim', '-format', '%wx%h', 'info:'], { encoding: 'utf8' });
    } catch (err) { console.log(`  ${e.cle} : ${err.message}`); continue; }
    const [l, h] = boite.split('x').map(Number);
    const ratio = Math.max(l || 0, h || 0) / 128;
    console.log(`  ${e.cle.padEnd(20)} ${boite.padEnd(9)} remplissage ${String(Math.round(ratio * 100)).padStart(3)} % · ${String(Math.round(taille / 1024)).padStart(4)} ko ${ratio >= 0.9 ? '✅' : '⚠️'}`);
  }
})().catch(e => { console.error('FATAL :', e.message); process.exit(1); });
