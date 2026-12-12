// Consumibles / boosts con CARGAS (v7.17). Una carga = UNA expedición completada (no horas). Se venden en la Tienda de Expedición
// rotativa junto a los legendarios (rotan cada 24 h). TODO se configura aquí; el cálculo de precios está en `npm run boost:ev`.
//
// KINDS  = el efecto de cada boost.   PACKS = lo que se vende (tipo + cuántas cargas + precio).
//  · double (💰): x2 Coinks en las expediciones EXITOSAS. El extra está limitado a `maxExtra` Coinks por expedición para que valga lo mismo
//                 de forma razonable en todas las zonas (y no rompa el techo de 35,000).
//  · luck   (🍀): "mejor loot": multiplica la suerte de la zona (más probabilidad de rarezas altas) y suma probabilidad de encontrar equipo.
const KINDS = {
  double: { emoji: '💰', mult: 2, maxExtra: 1500 },
  luck: { emoji: '🍀', rarityMult: 1.15, dropBonus: 0.15 },
  // v7.22 — boosts de riesgo/recompensa y de ruta (se suman a los dos anteriores; pueden combinarse):
  //  · shield  (🛡️): +10 puntos de supervivencia (sin pasar del techo de la zona) y el jefe no puede emboscarte (sin robo) en esa expedición.
  //  · gamble  (🎲): -10 puntos de supervivencia a cambio de +200 % de Coinks al volver con vida (extra máx. 4,000 por expedición).
  //  · mend    (🔩): el objeto exclusivo equipado que MÁS cuesta por uso no gasta ese uso (solo uno, aunque lleves tres).
  //  · jackpot (🎰): al volver con vida, `chance` (15 %) de premio gordo: +300 % de Coinks (extra máx. 4,500). Es varianza pura: el valor esperado es bajo.
  shield: { emoji: '🛡️', survival: 0.10, blockBoss: true },
  gamble: { emoji: '🎲', survival: -0.10, mult: 3, maxExtra: 4000 },
  mend: { emoji: '🔩' },
  jackpot: { emoji: '🎰', chance: 0.15, mult: 4, maxExtra: 4500 },
};

// Precio por carga (ver `npm run boost:ev` para el cálculo): x2 ≈ 550 · suerte ≈ 700 · escudo ≈ 1,000 · apuesta ≈ 900 · remache ≈ 1,000 · jackpot ≈ 300.
// Los packs grandes tienen ~10 % de descuento. Cada rotación (24 h) se exponen BOOSTS_PER_ROTATION tipos distintos (el tamaño S/L se sortea).
const PACKS = {
  boost_double_s: { kind: 'double', charges: 4, price: 2200 },
  boost_double_l: { kind: 'double', charges: 10, price: 5000 },
  boost_luck_s: { kind: 'luck', charges: 4, price: 2800 },
  boost_luck_l: { kind: 'luck', charges: 10, price: 6300 },
  boost_shield_s: { kind: 'shield', charges: 3, price: 3000 },
  boost_shield_l: { kind: 'shield', charges: 8, price: 7200 },
  boost_gamble_s: { kind: 'gamble', charges: 4, price: 3600 },
  boost_gamble_l: { kind: 'gamble', charges: 10, price: 8100 },
  boost_mend_s: { kind: 'mend', charges: 3, price: 3000 },
  boost_mend_l: { kind: 'mend', charges: 8, price: 7400 },
  boost_jackpot_s: { kind: 'jackpot', charges: 5, price: 1500 },
  boost_jackpot_l: { kind: 'jackpot', charges: 12, price: 3300 },
};
const BOOSTS_PER_ROTATION = 3; // de los 6 tipos, cuántos se venden cada día (nunca repite los del día anterior mientras haya alternativas)

const STOCK = 5; // unidades por pack, por servidor y rotación (además: máximo 1 por persona y rotación)
const MAX_CHARGES = 20; // tope de cargas acumuladas por tipo: si la compra lo supera, se rechaza ANTES de cobrar

const isBoost = (id) => Object.prototype.hasOwnProperty.call(PACKS, id);
const KIND_IDS = Object.keys(KINDS);

module.exports = { KINDS, PACKS, STOCK, MAX_CHARGES, BOOSTS_PER_ROTATION, isBoost, KIND_IDS };
