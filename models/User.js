const mongoose = require('mongoose');

const inventoryItemSchema = new mongoose.Schema({
  itemId: { type: String, required: true }, // clave en data/gameData.js
  obtainedAt: { type: Date, default: Date.now },
  usesLeft: { type: Number, default: null }, // usos restantes (solo objetos exclusivos; null = ilimitado)
});

const userSchema = new mongoose.Schema(
  {
    discordId: { type: String, required: true, unique: true },
    coinks: { type: Number, default: 0, min: 0 },
    // Solo para el leaderboard: Coinks GANADOS este mes (se pone a 0 el día 1). No es saldo: gastarlo o perderlo no lo cambia.
    monthlyCoinks: { type: Number, default: 0, min: 0 },
    lang: { type: String, enum: ['es', 'en'], default: null }, // preferencia manual; null = detección automática
    piggy: {
      name: { type: String, default: 'Cerdito' },
      equipped: {
        weapon: { type: String, default: null },
        armor: { type: String, default: null },
        helmet: { type: String, default: null }, // v2: ranura nueva (los usuarios antiguos la reciben como null)
      },
      // usos restantes del objeto EQUIPADO en cada ranura (null = ilimitado)
      equippedUses: {
        weapon: { type: Number, default: null },
        armor: { type: Number, default: null },
        helmet: { type: Number, default: null },
      },
      inventory: { type: [inventoryItemSchema], default: [] },
      // Boosts con CARGAS (v7.17, Tienda de Expedición): cada carga dura UNA expedición. Ver data/boosts.js.
      boosts: {
        double: { type: Number, default: 0, min: 0 }, // x2 Coinks
        luck: { type: Number, default: 0, min: 0 }, // mejor loot
        shield: { type: Number, default: 0, min: 0 }, // v7.22: +supervivencia y sin emboscada del jefe
        gamble: { type: Number, default: 0, min: 0 }, // v7.22: -supervivencia, +50 % Coinks
        mend: { type: Number, default: 0, min: 0 }, // v7.22: un objeto exclusivo no gasta uso
        jackpot: { type: Number, default: 0, min: 0 }, // v7.22: 12 % de premio gordo
      },
      stats: {
        expeditions: { type: Number, default: 0 },
        survived: { type: Number, default: 0 },
        deaths: { type: Number, default: 0 },
        totalLoot: { type: Number, default: 0 },
      },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('User', userSchema);
