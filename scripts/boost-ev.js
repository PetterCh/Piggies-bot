// Balance de los boosts con cargas:  npm run boost:ev
// Para cada zona calcula cuántos Coinks aporta UNA carga de cada boost (valor esperado COMPLETO: éxito, muerte, robo del jefe y desgaste de equipo)
// con distintos equipos, y lo compara con el precio por carga. Cambia data/boosts.js y vuelve a ejecutarlo para ajustar.
const { ZONES, ITEMS, SLOTS, RARITIES, RARITY_INFO, SELL_PRICE, survivalOf, MAX_COINKS_PER_EXPEDITION, MAX_SURVIVAL, BOSS, USES_BY_RARITY, SHOP_PRICE } = require('../data/gameData');
const { KINDS, PACKS } = require('../data/boosts');

const WALLET = Number(process.env.WALLET) || 50000; // cartera típica para el robo del jefe (5 % hasta 10,000)
const best = (source, rarity) => Object.fromEntries(SLOTS.map((s) => [s, Object.keys(ITEMS).filter((id) => ITEMS[id].source === source && ITEMS[id].type === s && ITEMS[id].rarity === rarity).sort((a, b) => ITEMS[b].bonus - ITEMS[a].bonus)[0] || null]));
const sets = { 'sin equipo': {}, 'normal legend.': best('normal', 'legendary'), 'tienda épico': best('shop', 'epic'), 'tienda legend.': best('shop', 'legendary') };
const clamp = (n) => Math.min(MAX_COINKS_PER_EXPEDITION, Math.max(1, Math.round(n)));
const dist = (luck) => { const w = RARITIES.map((r, i) => RARITY_INFO[r].weight * Math.pow(luck, i)); const t = w.reduce((a, b) => a + b); return w.map((x) => x / t); };
const wearCost = (eq) => Math.max(0, ...SLOTS.map((s) => { const it = ITEMS[eq[s]]; return it?.maxUses ? (SHOP_PRICE[it.rarity] || 1500) / it.maxUses : 0; })); // lo que ahorra "mend"

/** Valor esperado de UNA expedición completada con los boosts `b` (sin perks de equipo ni eventos: base común). */
function ev(z, eq, b = {}) {
  const ceiling = Math.min(MAX_SURVIVAL, z.maxSurvival);
  const p = Math.max(0.01, Math.min(ceiling, survivalOf(z, eq, null) + (b.shield ? KINDS.shield.survival : 0) + (b.gamble ? KINDS.gamble.survival : 0)));
  const pr = dist(z.luck * (b.luck ? KINDS.luck.rarityMult : 1));
  const drop = Math.min(1, z.dropChance + (b.luck ? KINDS.luck.dropBonus : 0));
  const ok = RARITIES.reduce((s, r, i) => {
    const [lo, hi] = RARITY_INFO[r].coinks;
    let avg = 0;
    for (let c = lo; c <= hi; c++) {
      const base = c * z.rewardMult;
      const extra = (b.double ? Math.min(KINDS.double.maxExtra, base * (KINDS.double.mult - 1)) : 0) + (b.gamble ? Math.min(KINDS.gamble.maxExtra, base * (KINDS.gamble.mult - 1)) : 0)
        + (b.jackpot ? KINDS.jackpot.chance * Math.min(KINDS.jackpot.maxExtra, base * (KINDS.jackpot.mult - 1)) : 0);
      avg += clamp(base + extra);
    }
    return s + pr[i] * (avg / (hi - lo + 1) + drop * SELL_PRICE[r]);
  }, 0);
  const theft = z.boss && !b.shield ? (1 - p) * BOSS.chance * Math.min(BOSS.maxSteal, WALLET * BOSS.stealPct) : 0;
  return p * ok - theft + (b.mend ? wearCost(eq) : 0);
}

const pad = (s, n) => String(s).padEnd(n);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const perCharge = (kind) => { const ps = Object.entries(PACKS).filter(([, p]) => p.kind === kind).map(([, p]) => p.price / p.charges); return { min: Math.min(...ps), max: Math.max(...ps) }; };

console.log(`Ganancia esperada por CARGA (Coinks) = EV con boost − EV sin boost, y % neto sobre el precio por carga (pack pequeño). Cartera supuesta: ${fmt(WALLET)}\n`);
for (const kind of Object.keys(KINDS)) {
  const price = perCharge(kind);
  console.log(`${KINDS[kind].emoji} ${kind} — precio por carga: ${fmt(price.max)} (pack pequeño) / ${fmt(price.min)} (pack grande)`);
  console.log(pad('zona', 8), ...Object.keys(sets).map((k) => pad(k, 20)));
  for (const z of Object.values(ZONES)) {
    const cols = Object.values(sets).map((eq) => { const x = ev(z, eq, { [kind]: true }) - ev(z, eq); return pad(`${fmt(x)} (${x / price.max - 1 >= 0 ? '+' : ''}${Math.round((x / price.max - 1) * 100)}%)`, 20); });
    console.log(pad(z.id, 8), ...cols);
  }
  console.log('');
}
console.log('Packs en la tienda:'); for (const [id, p] of Object.entries(PACKS)) console.log(`  ${pad(id, 16)} ${pad(p.charges + ' cargas', 10)} ${pad(fmt(p.price), 7)} (${fmt(p.price / p.charges)}/carga)`);
