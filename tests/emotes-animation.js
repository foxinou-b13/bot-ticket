'use strict';
// Vérifie le rythme des GIF après redimensionnement, à partir des durées
// relevées dans les GIF fournis (et du GIF warning déjà présent au dépôt).
// Nécessite ImageMagick, comme les autres tests de gabarit du projet.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const fixture = require('./emotes-animation-fixture.json');
const repertoire = path.join(__dirname, '..', 'assets', 'emotes');
const catalogue = require('../assets/emotes/catalogue.json');
const emotes = catalogue.emotes.filter(e => e.cle.startsWith('ea_'));
assert.equal(emotes.length, 93);
assert.equal(Object.keys(fixture).length, 93);
let images = 0;
for (const e of emotes) {
  const attendu = fixture[e.cle];
  assert.ok(attendu, `Référence absente : ${e.cle}`);
  const chemin = path.join(repertoire, e.fichier);
  const bytes = fs.readFileSync(chemin);
  assert.equal(bytes.subarray(0, 3).toString(), 'GIF', `${e.cle} : format GIF`);
  assert.ok(bytes.length <= 256 * 1024, `${e.cle} : GIF trop lourd`);
  assert.equal(bytes.readUInt16LE(6), 128, `${e.cle} : largeur`);
  assert.equal(bytes.readUInt16LE(8), 128, `${e.cle} : hauteur`);
  const index = bytes.indexOf('NETSCAPE2.0');
  assert.ok(index >= 0 && bytes[index + 11] === 3 && bytes[index + 12] === 1,
    `${e.cle} : extension de boucle absente`);
  assert.equal(bytes.readUInt16LE(index + 13), attendu.loop, `${e.cle} : boucle modifiée`);
  const brut = execFileSync('magick', ['identify', '-format', '%T ', chemin], { encoding: 'utf8' }).trim();
  const durees = brut.split(/\s+/).map(n => Number(n) * 10);
  assert.deepEqual(durees, attendu.durations_ms, `${e.cle} : durée ou nombre d'images modifié`);
  assert.ok(durees.length > 1, `${e.cle} : animation manquante`);
  images += durees.length;
}
console.log(`${emotes.length} GIF animés : ${images} images, cadence et boucle conservées.`);
