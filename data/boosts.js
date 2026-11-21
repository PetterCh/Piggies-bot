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
};

// Precio por carga ≈ 550 (x2) y ≈ 700 (suerte); los packs grandes tienen ~10 % de descuento.
// Cada día aparece UN pack de cada tipo (el tamaño, S o L, se sortea y no repite el del día anterior).
const PACKS = {
  boost_double_s: { kind: 'double', charges: 4, price: 2200 },
  boost_double_l: { kind: 'double', charges: 10, price: 5000 },
  boost_luck_s: { kind: 'luck', charges: 4, price: 2800 },
  boost_luck_l: { kind: 'luck', charges: 10, price: 6300 },
};

const STOCK = 5; // unidades por pack, por servidor y rotación (además: máximo 1 por persona y rotación)
const MAX_CHARGES = 20; // tope de cargas acumuladas por tipo: si la compra lo supera, se rechaza ANTES de cobrar

const isBoost = (id) => Object.prototype.hasOwnProperty.call(PACKS, id);
const KIND_IDS = Object.keys(KINDS);

module.exports = { KINDS, PACKS, STOCK, MAX_CHARGES, isBoost, KIND_IDS };
