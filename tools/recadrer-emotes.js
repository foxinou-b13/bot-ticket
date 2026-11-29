#!/usr/bin/env node
'use strict';
/**
 * tools/recadrer-emotes.js — met TOUTES les emotes de la bibliotheque a la
 * taille d un emoji classique.
 *
 * Pourquoi ce script : Discord rend un emoji custom dans un cadre carre
 * (22 px en ligne, 16 px sur un bouton) en prenant l IMAGE ENTIERE comme
 * cadre. Un fichier 128x128 dont le dessin ne fait que 90 px de large est
 * donc affiche a 15 px au lieu de 22 — c est exactement l effet « trop petit »
 * reproche. La parade : rogner chaque frame sur sa boite englobante reelle,
 * puis recoller le dessin CENTRE dans un cadre 128x128 rempli a ~94 %.
 *
 * Deux pieges que ce script evite (et qu une premiere version ignorait) :
 *  - la boite doit couvrir TOUTES les frames (sinon les frames « brillantes »
 *    sont coupees) et avec les VRAIS decales : « %@ » d ImageMagick rend une
 *    boite PAR frame, avec un offset ramene a +0+0, ce qui decale le crop et
 *    rogne le dessin ;
 *  - « -extent » sans « -gravity center » colle le contenu en haut a gauche.
 *
 * Mesure robuste quelle que soit la couleur du dessin (y compris un trait gris
 * fonce) : on extrait le canal alpha, on prend le MAX de toutes les frames
 * (union des zones opaques), puis un « -trim » donne la boite reelle, offsets
 * compris.
 *
 * Le script relit toujours les fichiers BRUTS (dossier EMOTES_BRUTS) : il est
 * donc rejouable a l infini sans derive ni perte de qualite.
 *
 *   node tools/recadrer-emotes.js --dry            → mesure sans rien ecrire
 *   node tools/recadrer-emotes.js                  → recadre et ecrit
 *   node tools/recadrer-emotes.js --cle=ea_minus   → un seul fichier (test)
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const RACINE = path.resolve(__dirname, '..');
const DEPOT_BRUT = process.env.EMOTES_BRUTS || '/home/user/emotes-bruts';
const CIBLE = Number(process.env.EMOTES_CIBLE || 120); // dessin = 120/128 du cadre
const CADRE = 128;
const OCTETS_MAX = 244 * 1024; // limite Discord : 256 ko, on garde une marge
const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const FILTRE = (args.find(a => a.startsWith('--cle=')) || '').split('=')[1] || null;

function sh(cmd) {
  return execFileSync('bash', ['-c', cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

/** Boite englobante union, toutes frames : « 110x78+9+25 » → objet. */
function boiteUnion(fichier) {
  const brut = sh(
    `magick ${JSON.stringify(fichier)} -coalesce -alpha extract -evaluate-sequence max ` +
      `-fuzz 5% -trim -format "%wx%h %O" info:`
  );
  const m = /^(\d+)x(\d+)\s+([+-]\d+)([+-]\d+)$/.exec(brut);
  if (!m) return null;
  return { l: +m[1], h: +m[2], x: parseInt(m[3], 10), y: parseInt(m[4], 10), brut };
}

/** Vrai nombre d'images (identify -format %n est peu fiable en multi-frame). */
function nbFrames(fichier) {
  const n = parseInt(sh(`magick identify ${JSON.stringify(fichier)} 2>/dev/null | wc -l`), 10);
  return Number.isFinite(n) ? n : 1;
}

/** « -crop LxH+X+Y » avec des signes corrects meme si l offset est negatif. */
function optCrop(b) {
  return `-crop ${b.l}x${b.h}${b.x >= 0 ? '+' : ''}${b.x}${b.y >= 0 ? '+' : ''}${b.y}`;
}

/** Recadre + centre une image (gif anime ou png fixe) dans un cadre 128². */
function recadrer(source, sortie, b, cote) {
  const ratio = Math.min(cote / b.h, cote / b.l);
  const larg = Math.max(1, Math.round(b.l * ratio));
  const haut = Math.max(1, Math.round(b.h * ratio));
  const gif = /\.gif$/i.test(source);
  const flags = gif ? `-loop 0 -dispose previous${cote < CIBLE ? ' -layers optimize' : ''}` : '';
  sh(
    `magick ${JSON.stringify(source)} -coalesce ${optCrop(b)} +repage ` +
      `-filter Lanczos -resize ${larg}x${haut}! ` +
      `-gravity center -background none -extent ${CADRE}x${CADRE} ${flags} ${JSON.stringify(sortie)}`
  );
  return { larg, haut };
}

const rapports = [];
const sautes = [];
const fichiers = fs
  .readdirSync(DEPOT_BRUT)
  .filter(f => /\.(gif|png)$/i.test(f))
  .filter(f => !FILTRE || f.startsWith(FILTRE))
  .sort();

let ecrits = 0;
for (const f of fichiers) {
  const source = path.join(DEPOT_BRUT, f);
  const cle = f.replace(/\.(gif|png)$/i, '');
  const destination = path.join(RACINE, 'assets/emotes', f);
  if (!fs.existsSync(destination) && !DRY) {
    sautes.push(`${cle} (absent de assets/emotes — non reintroduit)`);
    continue;
  }
  const b = boiteUnion(source);
  if (!b || b.l < 8 || b.h < 8) {
    sautes.push(`${cle} (mesure vide : ${b ? b.brut : 'aucune'})`);
    continue;
  }
  const avant = { l: b.l, h: b.h, x: b.x, y: b.y, ratio: +(Math.max(b.l, b.h) / CADRE).toFixed(3) };
  if (DRY) {
    rapports.push({ cle, avant, ratioApres: +(CIBLE / CADRE).toFixed(3) });
    continue;
  }
  const tempora = path.join(RACINE, 'assets', 'emotes', '.recadre-' + f); // meme systeme de fichiers que la destination
  let cote = CIBLE;
  recadrer(source, tempora, b, cote);
  let octets = fs.statSync(tempora).size;
  while (octets > OCTETS_MAX && cote > 70) {
    cote -= 12;
    recadrer(source, tempora, b, cote);
    octets = fs.statSync(tempora).size;
  }
  if (octets > OCTETS_MAX) {
    sautes.push(`${cle} (trop lourd : ${(octets / 1024).toFixed(0)} ko meme a ${cote} px)`);
    fs.unlinkSync(tempora);
    continue;
  }
  // ── auto-controle : ce qui est ecrit doit etre conforme ──
  const a = boiteUnion(tempora);
  const ratioApres = a ? Math.max(a.l, a.h) / CADRE : 0;
  const framesAvant = nbFrames(source);
  const framesApres = nbFrames(tempora);
  const opaque = +sh(`magick ${JSON.stringify(tempora + '[0]')} -background black -alpha remove -alpha off -format "%[fx:mean]" info:`);
  const decentrage = a ? Math.max(Math.abs(a.x + a.l / 2 - CADRE / 2), Math.abs(a.y + a.h / 2 - CADRE / 2)) : 999;
  const controles = [];
  if (!a) controles.push('boite introuvable apres ecriture');
  else {
    if (ratioApres < 0.86) controles.push(`remplissage ${Math.round(ratioApres * 100)} % < 86 %`);
    if (decentrage > 3) controles.push(`decentre de ${decentrage} px`);
    if (a.l > CADRE || a.h > CADRE) controles.push('deborde du cadre');
  }
  if (framesAvant > 1 && framesApres !== framesAvant) controles.push(`frames ${framesApres} ≠ ${framesAvant}`);
  if (opaque < 0.02) controles.push('image quasi vide');
  if (controles.length) {
    sautes.push(`${cle} → ${controles.join(', ')}`);
    fs.unlinkSync(tempora);
    continue;
  }
  fs.renameSync(tempora, destination);
  ecrits++;
  rapports.push({ cle, avant, apres: { l: a.l, h: a.h, x: a.x, y: a.y, ratio: +ratioApres.toFixed(3), octets, frames: framesApres, cote } });
}

const ratios = rapports.map(r => (r.apres ? r.apres.ratio : r.ratioApres)).filter(Boolean);
const moyenne = ratios.length ? ratios.reduce((x, y) => x + y, 0) / ratios.length : 0;
const min = ratios.length ? Math.min(...ratios) : 0;
console.log(`fichiers ecrits : ${ecrits}/${fichiers.length} · remplissage moyen ${Math.round(moyenne * 100)} % · minimum ${Math.round(min * 100)} %`);
if (sautes.length) console.log(`\n⚠️ ${sautes.length} fichier(s) non ecrits :\n  ` + sautes.slice(0, 30).join('\n  '));
const agrandis = rapports.filter(r => r.avant && r.avant.ratio < 0.8).sort((p, q) => p.avant.ratio - q.avant.ratio);
if (agrandis.length) {
  console.log(`\ndessin re-agrandi (avant < 80 % du cadre) : ${agrandis.length} fichier(s)`);
  agrandis.slice(0, 14).forEach(r => console.log(`  ${r.cle} : ${r.avant.l}×${r.avant.h} → ${r.apres ? r.apres.l + '×' + r.apres.h : '—'}`));
}
fs.writeFileSync('/tmp/recadrage-rapport.json', JSON.stringify(rapports, null, 1));
console.log('\nrapport detaille : /tmp/recadrage-rapport.json');
