// Balance de los boosts con cargas:  npm run boost:ev
// Para cada zona calcula cuántos Coinks EXTRA aporta UNA carga de cada boost (valor esperado, incluyendo la probabilidad de morir) con
// distintos equipos, y lo compara con el precio por carga. Cambia data/boosts.js y vuelve a ejecutarlo para ajustar.
const { ZONES, ITEMS, SLOTS, RARITIES, RARITY_INFO, SELL_PRICE, survivalOf, MAX_COINKS_PER_EXPEDITION } = require('../data/gameData');
const { KINDS, PACKS } = require('../data/boosts');

const best = (source, rarity) => Object.fromEntries(SLOTS.map((s) => [s, Object.keys(ITEMS).filter((id) => ITEMS[id].source === source && ITEMS[id].type === s && ITEMS[id].rarity === rarity).sort((a, b) => ITEMS[b].bonus - ITEMS[a].bonus)[0] || null]));
const sets = { 'sin equipo': {}, 'normal legend.': best('normal', 'legendary'), 'tienda épico': best('shop', 'epic') };
const clamp = (n) => Math.min(MAX_COINKS_PER_EXPEDITION, Math.max(1, Math.round(n)));
const dist = (luck) => { const w = RARITIES.map((r, i) => RARITY_INFO[r].weight * Math.pow(luck, i)); const t = w.reduce((a, b) => a + b); return w.map((x) => x / t); };

/** Valor esperado de una expedición EXITOSA con/sin boosts (sin perks de equipo ni eventos: es la base común). */
function evOk(z, { double = false, luck = false } = {}) {
  const p = dist(z.luck * (luck ? KINDS.luck.rarityMult : 1));
  const drop = Math.min(1, z.dropChance + (luck ? KINDS.luck.dropBonus : 0));
  return RARITIES.reduce((s, r, i) => {
    const [lo, hi] = RARITY_INFO[r].coinks;
    let avg = 0;
    for (let c = lo; c <= hi; c++) { const base = c * z.rewardMult; avg += clamp(base + (double ? Math.min(KINDS.double.maxExtra, base * (KINDS.double.mult - 1)) : 0)); }
    return s + p[i] * (avg / (hi - lo + 1) + drop * SELL_PRICE[r]); // coinks + valor de venta del equipo que cae
  }, 0);
}

const pad = (s, n) => String(s).padEnd(n);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const perCharge = (kind) => { const ps = Object.entries(PACKS).filter(([, p]) => p.kind === kind).map(([, p]) => p.price / p.charges); return { min: Math.min(...ps), max: Math.max(...ps) }; };

console.log(`Extra esperado por CARGA (Coinks) = P(éxito) × (EV con boost − EV sin boost), y % de ganancia neta sobre el precio por carga\n`);
for (const kind of Object.keys(KINDS)) {
  const price = perCharge(kind);
  console.log(`${KINDS[kind].emoji} ${kind} — precio por carga: ${fmt(price.max)} (pack pequeño) / ${fmt(price.min)} (pack grande)`);
  console.log(pad('zona', 8), ...Object.keys(sets).map((k) => pad(k, 22)));
  for (const z of Object.values(ZONES)) {
    const gain = evOk(z, { [kind]: true }) - evOk(z);
    const cols = Object.values(sets).map((eq) => { const x = survivalOf(z, eq, null) * gain; return pad(`${fmt(x)} (${x / price.max - 1 >= 0 ? '+' : ''}${Math.round((x / price.max - 1) * 100)}%)`, 22); });
    console.log(pad(z.id, 8), ...cols);
  }
  console.log('');
}
console.log('Packs en la tienda:', Object.entries(PACKS).map(([id, p]) => `${id}: ${p.charges} cargas por ${fmt(p.price)} (${fmt(p.price / p.charges)}/carga)`).join(' | '));
