/**
 * tests/preview-rendu.js — SIMULATION VISUELLE fidèle à Discord mobile.
 *
 * Fait tourner les VRAIS handlers avec des cartes réelles, capture le payload
 * v2 (celui que Discord reçoit), puis DESSINE chaque scène en PNG aux tailles
 * exactes de Discord : texte 15px, émoji en ligne 22px, bouton 32px de haut
 * avec émoji 16px. À côté : le même texte avec un émoji Unicode standard pour
 * comparer. Ce fichier ne pousse RIEN vers Discord : pure lecture.
 */
const fs = require('node:fs');
const path = require('node:path');
const { execSync } = require('node:child_process');
const store = require('../utils/store');
const h = require('../handlers/ticketHandler');
const emojis = require('../utils/emojis');
require('../utils/emotes-patch').appliquer();

store.charger();
const G = 'g-preview';
store.setGuild(G, {
  categoryId: 'cat-p', logChannelId: 'log-p', panelChannelId: 'pan-p', staffRoleIds: ['role-staff'],
  panelMode: 'menu',
  bouton: {
    configure: true, categoryId: 'cat-p', panelChannelId: 'pan-p', logChannelId: 'log-p',
    staffRoleIds: ['role-staff'], panelMessageId: 'm-panneau-b',
    items: [
      { id: 'b1', label: 'Création de bot', emoji: '🛠️', couleur: 'bleu', categoryId: null, staffRoleIds: ['role-staff'] },
      { id: 'b2', label: 'Signalement bug', emoji: '🐞', couleur: 'rouge', categoryId: null, staffRoleIds: [] },
    ],
    panel: { titre: 'Support du serveur', description: 'Un bouton par besoin, clique celui qui te correspond.', image: null, bouton: null },
  },
  panel: { titre: null, description: null, selecteur: null, image: null },
  types: [
    { id: 't1', nom: 'Création de bot', emoji: '🛠️', description: null, categoryId: null, staffRoleIds: ['role-staff'] },
    { id: 't2', nom: 'Configuration de bot', emoji: '⚙️', description: null, categoryId: null, staffRoleIds: ['role-staff'] },
    { id: 't3', nom: 'Autre demande', emoji: '💬', description: null, categoryId: null, staffRoleIds: ['role-staff'] },
  ],
});
store.addTicket(G, 'c-prev', { numero: 8, userId: 'u-fox', sujet: 'Test', typeId: 't1', typeNom: 'Création de bot', typeEmoji: '🛠️', staffRoleIds: ['role-staff'], claimedBy: null, createdAt: Date.now() - 60000, messageId: 'm-prev' });

// ——— les vrais emojis d'app du bot (ids réels de prod) ———
const T = process.env.DISCORD_TOKEN;
if (!T) { console.error('DISCORD_TOKEN requis (chargement des ids réels)'); process.exit(1); }

const TMP = '/tmp/preview';
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });

const norm = p => JSON.parse(JSON.stringify(p));

function norm2(p) { try { return JSON.parse(JSON.stringify(p)); } catch { return p; } }
function norm3(p) { try { return JSON.parse(JSON.stringify(p)); } catch { return p; } }

// ═══════════ MOCKS D'INTERACTION (mêmes que les suites) ═══════════
function ctx(cap) {
  const canal = {
    id: 'c-prev', name: 'ticket-8-creation-de-bot',
    send: async p => { cap.sent = cap.sent || []; cap.sent.push(p); return { id: 'm-n', pin: async () => ({}), edit: async () => ({}) }; },
    delete: async () => ({}), edit: async () => canal, setTopic: async () => ({}),
    permissionOverwrites: { edit: async () => ({}), delete: async () => ({}) },
    messages: { fetch: async () => ({ filter: () => new Map(), find: () => null, size: 0 }) },
  };
  const guild = {
    id: G, name: 'Aperçu',
    roles: { everyone: { id: 'every' }, cache: new Map([['role-staff', { id: 'role-staff', name: 'Staff' }]]) },
    members: { me: { id: 'bot-1' }, fetch: async () => ({ id: 'u-fox', user: { username: 'Fox', bot: false }, roles: { add: async () => ({}) } }) },
    channels: { fetch: async () => canal, create: async o => ({ ...canal, id: 'c-new', name: (o && o.name) || 'x' }), cache: new Map([['c-prev', canal]]) },
    emojis: { cache: new Map() },
  };
  return { canal, guild };
}
function inter(cap, over, ) {
  const { guild, canal } = ctx(cap);
  const it = {
    guild, guildId: G, channel: canal, channelId: 'c-prev',
    member: { permissions: { has: () => true }, roles: { cache: new Set(['role-staff']) }, id: 'u-fox' },
    user: { id: over.userId || 'u-fox', username: 'Fox', bot: false, tag: 'Fox#0001' },
    client: { user: { id: 'bot-1' }, emojis: {}, users: { fetch: async () => ({ send: async p => { (cap.dm = cap.dm || []).push(p); return {}; } }) } },
    message: { id: 'm-prev', edit: async p => { cap.edited = p; return it.message; } },
    replied: false, deferred: false, isRepliable: () => true,
    isButton: () => true, isStringSelectMenu: () => true, isAnySelectMenu: () => true,
    customId: over.customId, values: over.values || [], fields: over.fields || null,
    showModal: async m => { cap.modal = m; cap.done = 'modal'; },
    reply: async p => { cap.payload = p; cap.done = 'reply'; return {}; },
    deferReply: async () => { cap.done = 'defer'; }, deferUpdate: async () => { cap.done = 'defer'; },
    update: async p => { cap.payload = p; cap.done = 'update'; return {}; },
    editReply: async p => { cap.payload = p; cap.done = 'edit'; }, followUp: async p => { cap.payload = cap.payload || p; },
  };
  return it;
}

// ═══════════ CAPTURE DES SCÈNES RÉELLES ═══════════
async function capturerScenes() {
  const scenes = [];
  // 1. le panneau MENU (choix du type) — construit par le handler lui-même
  {
    const cap = {};
    const it = inter(cap, { customId: 'tkt:main' });
    await h.handleSelectMenu(it).catch(() => {});
    const p = norm2(cap.payload || cap.sent?.[0]);
    if (p) scenes.push({ nom: 'Panneau — choisir un type de ticket', payload: p });
  }
  // 2. la carte du ticket (après ouverture) — via le bouton réclamer qui fait un update
  {
    const cap = {};
    const it = inter(cap, { customId: 'ticket:reclamer' });
    await h.handleButton(it).catch(() => {});
    const p = norm2(cap.edited || cap.payload);
    if (p) scenes.push({ nom: 'Carte du ticket #8 · « pris en charge »', payload: p });
  }
  // 3. erreur : double clic sur un bouton disparu
  {
    const cap = {};
    const it = inter(cap, { customId: 'ticket:ouvrir:inexistant' });
    await h.handleButton(it).catch(() => {});
    const p = norm2(cap.payload);
    if (p) scenes.push({ nom: 'Erreur — bouton qui n\'existe plus', payload: p });
  }
  // 4. menu « Gérer ce ticket… »
  {
    const cap = {};
    const it = inter(cap, { customId: 'ticket:gerer-menu' });
    await h.handleButton(it).catch(() => {});
    let p = norm2(cap.payload || cap.edited);
    if (!p) {
      // le menu est peut-être dans un autre chemin : on le prend depuis la carte du ticket (bouton select)
      p = null;
    }
    if (p) scenes.push({ nom: 'Menu « Gérer ce ticket… » (options)', payload: p });
  }
  // 5. le modal de fermeture (limites plateforme affichées telles quelles)
  {
    const cap = {};
    const it = inter(cap, { customId: 'ticket:fermer' });
    await h.handleButton(it).catch(() => {});
    if (cap.modal) scenes.push({ nom: 'Formulaire — fermer le ticket (modal)', modal: norm3(cap.modal) });
  }
  // 6. DM au membre à la fermeture : on capture via fermerTicket? trop invasif — on simule le payload dm
  {
    const { payload } = require('../utils/panneaux');
    const p = norm2(payload({ titre: '🔒 Ticket fermé', texte: 'Ton ticket **Ticket : #8** est fermé.\n✅ Récapitulatif : la transcription est dans le salon des logs.\n📬 Une réponse t\'attendait ?', ephemere: false }));
    scenes.push({ nom: 'DM au membre — ticket fermé', payload: p });
  }
  // 7. l'assistant du mode BOUTON, étape 1 (carte réelle du routeur)
  {
    const cap = {};
    const it = inter(cap, { customId: 'tktb:etape:1' });
    await h.handleButton(it).catch(() => {});
    const p = norm2(cap.payload || cap.edited);
    if (p) scenes.push({ nom: 'Assistant BOUTON — étape 1/6', payload: p });
  }
  // 8. le wizard d'un type (6 étapes) : étape « nom »
  {
    const cap = {};
    const it = inter(cap, { customId: 'tkt:wiz-act:t1:nom' });
    await h.handleButton(it).catch(() => {});
    const p = norm2(cap.payload || cap.edited);
    if (p) scenes.push({ nom: 'Wizard du type — étape nom', payload: p });
  }
  // 9. la ligne écrite dans le salon des journaux à la fermeture
  {
    const cap = {};
    const it = inter(cap, { customId: 'ticket:confirmer-fermeture' });
    await h.handleButton(it).catch(() => {});
    const p = norm2((cap.sent && cap.sent[0]) || cap.payload);
    if (p) scenes.push({ nom: 'Journal — trace de fermeture dans #logs', payload: p });
  }
  // 10. erreur : bouton d'un panneau supprimé (mode BOUTON)
  {
    const cap = {};
    const it = inter(cap, { customId: 'tktb:btn:mort' });
    await h.handleButton(it).catch(() => {});
    const p = norm2(cap.payload || cap.edited);
    if (p) scenes.push({ nom: "Erreur — bouton d'un panneau supprimé", payload: p });
  }
  return scenes;
}

// ═══════════ RENDU PNG fidèle Discord ═══════════
const fichierEmote = nom => {
  const cle = emojis.cleDe(nom) || nom;
  const entree = emojis.catalogue.emotes.find(e => e.cle === cle);
  return entree ? path.join(__dirname, '..', 'assets', 'emotes', entree.fichier) : null;
};
const FONT = '-font DejaVu-Sans';
const FONTS = '-font DejaVu-Sans-Bold';

function esc(s) { return s.replace(/(["'`\\$])/g, '\\$1'); }
function clean(s) { return String(s).replace(/\*\*/g, '').replace(/__(.+?)__/g, '$1'); }
function bold(s) { return /\*\*.+?\*\*/.test(String(s)); }

// découpe le texte en segments texte/gif
const GIF_TOKEN = /<a?:([a-z0-9_]+):(\d+)>/g;
function segments(txt) {
  const out = [];
  let last = 0, m;
  GIF_TOKEN.lastIndex = 0;
  while ((m = GIF_TOKEN.exec(txt)) !== null) {
    if (m.index > last) out.push({ t: 'txt', v: txt.slice(last, m.index) });
    out.push({ t: 'gif', nom: m[1] });
    last = m.index + m[0].length;
  }
  if (last < txt.length) out.push({ t: 'txt', v: txt.slice(last) });
  return out;
}

function rendreLigne(ligne, idx, sceneIdx, couleur, tailleTxt, tailleGif) {
  const dossier = `/tmp/preview/s${sceneIdx}`;
  fs.mkdirSync(dossier, { recursive: true });
  let k = 0;
  const morceaux = [];
  for (const seg of segments(ligne)) {
    const f = `${dossier}/l${idx}_${k}.png`;
    if (seg.t === 'txt') {
      const propre = clean(seg.v).trim();
      if (!propre) continue;
      const graisse = /\*\*/.test(seg.v) || bold(ligne) ? FONTS : FONT;
      execSync(`magick -background none -size 1000x140 -gravity West ${graisse} -fill "${couleur}" -pointsize ${tailleTxt} caption:"${esc(propre)}" -trim +repage "${f}"`);
    } else {
      const src = fichierEmote(seg.nom);
      if (src && fs.existsSync(src)) {
        execSync(`magick "${src}[0]" -coalesce -background none -gravity center -resize ${tailleGif}x${tailleGif} -extent ${tailleGif}x${tailleGif} "${f}"`);
      } else {
        execSync(`magick -size ${tailleGif}x${tailleGif} xc:none "${f}"`);
      }
    }
    morceaux.push(f); k++;
  }
  if (!morceaux.length) return null;
  const ligneFile = `${dossier}/ligne${idx}.png`;
  if (morceaux.length === 1) execSync(`magick "${morceaux[0]}" -background none "${ligneFile}"`);
  else execSync(`magick montage ${morceaux.map(m => `"${m}"`).join(' ')} -tile ${morceaux.length}x1 -geometry +3+0 -background none -tile-offset 0x0 "${ligneFile}"`);
  return ligneFile;
}

function nomEmoji(e) {
  if (!e) return null;
  if (typeof e === 'object') { if (e.id && e.name) return e.name; if (e.name) return e.id ? e.name : null; return null; }
  const m = String(e).match(/<a?:([a-z0-9_]+):\d+>/) || String(e).match(/^:([a-z0-9_]+):$/);
  return m ? m[1] : null;
}

function rendreBouton(b, sceneIdx, idx) {
  const dossier = `/tmp/preview/s${sceneIdx}`;
  const styles = { 1: '#5865f2', 2: '#4e5058', 3: '#248046', 4: '#da373c', 5: '#5865f2' };
  const bg = styles[b.style] || '#4e5058';
  const tf = `${dossier}/btn${idx}_t.png`;
  const label = clean(b.label || '');
  execSync(`magick -background none -size 1000x80 ${FONT} -fill white -pointsize 14 caption:"${esc(label)}" -trim +repage "${tf}"`);
  let contenu = tf;
  const nom = nomEmoji(b.emoji);
  if (nom) {
    const src = fichierEmote(nom);
    if (src && fs.existsSync(src)) {
      const ef = `${dossier}/btn${idx}_e.png`;
      execSync(`magick "${src}[0]" -background none -resize 16x16 -extent 16x16 "${ef}"`);
      const cf = `${dossier}/btn${idx}_c.png`;
      execSync(`magick montage "${ef}" "${tf}" -tile 2x1 -geometry +6+0 -background none "${cf}"`);
      contenu = cf;
    }
  }
  const [w, h] = execSync(`magick identify -format "%wx%h" "${contenu}"`).toString().split('x').map(Number);
  const W = Math.min(430, Math.max(88, w + 28));
  const H = 32;
  const mk = `${dossier}/btn${idx}_m.png`;
  const f = `${dossier}/btn${idx}.png`;
  execSync(`magick -size ${W}x${H} xc:black -fill white -draw "roundrectangle 0,0,${W - 1},${H - 1},8,8" "${mk}"`);
  execSync(`magick -size ${W}x${H} "xc:${bg}" "${contenu}" -gravity West -geometry +12+0 -composite "${mk}" -alpha off -compose CopyOpacity -composite "${f}"`);
  return f;
}

async function main() {
  // chargement des VRAIS ids d'application (comme au démarrage du bot)
  const r = await fetch('https://discord.com/api/v10/applications/1528495720158593074/emojis', { headers: { Authorization: `Bot ${T}` } });
  const json = await r.json();
  for (const e of json.items || json) emojis.appEmojis.set(e.name, { id: e.id, anime: !!e.animated });
  console.log('emojis d\'app chargés pour la simulation :', emojis.appEmojis.size);

  const scenes = await capturerScenes();
  console.log('scenes capturées depuis les vrais handlers :', scenes.map(s => s.nom).join(' | '));

  const planches = [];
  for (let si = 0; si < scenes.length; si++) {
    const s = scenes[si];
    const lignes = [];
    if (s.payload) {
      const rows = (s.payload.components || [s.payload]).map ? s.payload.components || [s.payload] : [];
      const kids = [];
      const walk = n => {
        if (Array.isArray(n)) { for (const x of n) walk(x); return; }
        if (!n || typeof n !== 'object') return;
        if (n.type === 10 && n.content) kids.push({ t: 'txt', v: n.content });
        if (n.type === 2) kids.push({ t: 'btn', v: n });
        if (n.type === 3) for (const o of n.options || []) kids.push({ t: 'opt', v: o });
        for (const k of ['components', 'accessory']) if (n[k]) walk(n[k]);
      };
      walk(rows);
      let idx = 0;
      for (const b of kids) {
        if (b.t === 'txt') {
          for (const ln of String(b.v).split('\n')) {
            const f = rendreLigne(ln, idx++, si, '#dbdee1', 15, 22);
            if (f && fs.existsSync(f)) lignes.push(f);
          }
        } else if (b.t === 'opt') {
          const fTxt = rendreLigne((b.v.emoji ? `<a:${b.v.emoji.name || b.v.emoji}:0>` : '') + '  ' + (b.v.label || '') + (b.v.description ? ' — ' + b.v.description : ''), idx++, si, '#dbdee1', 14, 20);
          if (fTxt && fs.existsSync(fTxt)) lignes.push(fTxt);
        } else if (b.t === 'btn') {
          try { const f = rendreBouton(b.v, si, idx++); if (f && fs.existsSync(f)) lignes.push(f); } catch { /* bouton simple */ }
        }
      }
    } else if (s.modal) {
      const note = rendreLigne('NOTE — dans les formulaires Discord n affiche PAS les emojis custom : le bot garde les emojis Unicode (comportement voulu, pas un oubli)', 899, si, '#f0b232', 13, 18);
      if (note && fs.existsSync(note)) lignes.push(note);
      const m = s.modal;
      for (const row of m.components || []) for (const c of row.components || []) {
        const f = rendreLigne('  ' + (c.label || '') + (c.value ? ' : « ' + c.value + ' »' : ''), 900 + lignes.length, si, '#b5bac1', 13, 18);
        if (f && fs.existsSync(f)) lignes.push(f);
      }
      const titre = rendreLigne(m.title ? 'Titre vu par Discord : ' + m.title : '', 999, si, '#ffffff', 16, 22);
      if (titre && fs.existsSync(titre)) lignes.unshift(titre);
    }
    const dossier = `/tmp/preview/s${si}`;
    if (!lignes.length) { console.log(s.nom + ' : aucune ligne rendue'); continue; }
    const planche = `/tmp/preview/planche${si}.png`;
    execSync(`magick montage ${lignes.map(l => `"${l}"`).join(' ')} -tile 1x -geometry +10+4 -background "#313338" -bordercolor "#26282c" -border 1x2 "${planche}"`);
    // largeur cible Discord ~440
    execSync(`magick "${planche}" -resize 460x "${planche}"`);
    planches.push(planche);
    // LÉGENDE au-dessus
    execSync(`magick -background "#1e1f22" -fill "#949ba4" -size 460x ${FONT} -pointsize 13 -gravity West caption:"${esc(s.nom)}" -trim +repage -bordercolor "#1e1f22" -border 6x4 "${dossier}/legende.png" && magick "${dossier}/legende.png" "${planche}" -background "#313338" -append "${planche}"`);
    console.log('planche ' + si + ' : ' + s.nom);
  }
  // ─── RÈGLE DE TAILLE : un émoji standard occupe 22 px en ligne, 16 px en
  // bouton. On dessine ces deux cadres vides ET notre emote dedans, à la même
  // échelle : si le dessin touche les bords, la taille est la bonne.
  const règle = (nom, cote, gif, ext) => {
    execSync(`magick -size ${cote}x${cote} xc:none -bordercolor "#f0b232" -border 1 -background "#313338" -flatten "/tmp/preview/${nom}.png"`);
    execSync(`magick assets/emotes/${gif}.gif -coalesce -layers merge -resize ${cote}x${cote} -gravity center -extent ${cote + 2}x${cote} -background "#313338" -flatten "/tmp/preview/${nom}-e.png"`);
    execSync(`magick "/tmp/preview/${nom}.png" "/tmp/preview/${nom}-e.png" -background "#313338" -gravity Center -geometry +14+0 +append -trim +repage -bordercolor "#313338" -border 10x6 "/tmp/preview/${nom}-ligne.png"`);
  };
  règle('cadre22', 22, 'ea_ticket');
  règle('cadre16', 16, 'ea_ticket');
  execSync(`magick -background "#1e1f22" -fill "#949ba4" -size 440x -font DejaVu-Sans -pointsize 13 -gravity West caption:"REGLE DE TAILLE — le cadre orange est un emoji standard : 22 px en ligne, 16 px en bouton. A droite, notre emote placee a cette echelle." -trim +repage -bordercolor "#1e1f22" -border 6x4 /tmp/preview/legende9.png`);
  execSync(`magick "/tmp/preview/cadre22-ligne.png" "/tmp/preview/cadre16-ligne.png" -background "#313338" -gravity West -geometry +0+6 -append -bordercolor "#313338" -border 12x8 /tmp/preview/regle.png`);
  execSync(`mkdir -p /tmp/preview/s9 && magick /tmp/preview/legende9.png /tmp/preview/regle.png -background "#313338" -gravity West -append -crop 460x200+0+0 +repage /tmp/preview/s9/uni.png`);
  const tout = planches.concat([fs.existsSync('/tmp/preview/s9/uni.png') ? '/tmp/preview/s9/uni.png' : null].filter(Boolean));
  execSync(`magick montage ${tout.map(x => `"${x}"`).join(' ')} -tile 1x -geometry +8+8 -background "#1e1f22" /tmp/preview/APERCU-EMOTES.png`);
  console.log('\nRÉSULTAT : /tmp/preview/APERCU-EMOTES.png');
}
main().catch(e => { console.error('PREVIEW ERREUR :', e.message); process.exit(1); });
