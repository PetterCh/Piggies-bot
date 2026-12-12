// Utilidades de los boosts con cargas (ver data/boosts.js): lectura de cargas del usuario y textos.
const { KINDS, KIND_IDS } = require('../data/boosts');
const { t } = require('../utils/i18n');

/** { double: 3, luck: 0 } a partir de un documento de usuario (lean o no). */
const chargesOf = (user) => Object.fromEntries(KIND_IDS.map((k) => [k, Math.max(0, Number(user?.piggy?.boosts?.[k]) || 0)]));

/** Descripción del efecto de un tipo, con sus números reales. */
const kindDesc = (L, kind) => {
  const k = KINDS[kind];
  return t(L, `boost.${kind}.desc`, {
    mult: k.mult, max: (k.maxExtra || 0).toLocaleString('en-US'), drop: Math.round((k.dropBonus || 0) * 100), rarity: Math.round(((k.rarityMult || 1) - 1) * 100),
    pts: Math.round(Math.abs(k.survival || 0) * 100), extra: Math.round(((k.mult || 1) - 1) * 100), chance: Math.round((k.chance || 0) * 100),
  });
};

/** Líneas "💰 Doble Botín: 4 cargas" solo de los boosts que el usuario tiene (vacío si no tiene ninguno). */
function activeLines(L, charges) {
  return KIND_IDS.filter((k) => charges[k] > 0).map((k) => t(L, 'boost.line', { emoji: KINDS[k].emoji, name: t(L, `boost.${k}.name`), n: charges[k] }));
}

module.exports = { chargesOf, kindDesc, activeLines };
