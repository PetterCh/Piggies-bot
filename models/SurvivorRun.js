const mongoose = require('mongoose');

// Partidas de Piggy Survivor. El servidor registra el INICIO (hora, coste de entrada, si da recompensa) y al terminar valida el resultado
// que reporta el cliente contra el tiempo real transcurrido antes de abonar Coinks. `open:true` = en curso (una sola por usuario).
const survivorRunSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    userName: { type: String, default: '' },
    guildId: { type: String, default: null },
    day: { type: String, required: true }, // día local (zona del leaderboard) "YYYY-MM-DD": para el límite diario
    status: { type: String, enum: ['pending', 'active', 'done', 'void'], default: 'pending' },
    open: { type: Boolean, default: true },
    rewarded: { type: Boolean, default: false }, // false = modo práctica (sin coste ni recompensa)
    fee: { type: Number, default: 0 },
    seed: { type: Number, default: 1 },
    startedAt: { type: Date, default: Date.now },
    endedAt: { type: Date, default: null },
    result: {
      cleared: { type: Number, default: 0 }, wave: { type: Number, default: 1 }, kills: { type: Number, default: 0 },
      boss: { type: Boolean, default: false }, timeMs: { type: Number, default: 0 }, level: { type: Number, default: 1 },
    },
    gross: { type: Number, default: 0 }, // recompensa calculada antes del tope diario
    payout: { type: Number, default: 0 }, // lo que realmente se abona
    paid: { type: Boolean, default: false },
    refunded: { type: Boolean, default: false }, // entrada devuelta (la partida no llegó a empezar)
    flagged: { type: String, default: '' }, // motivo si se descartó (resultado inválido, abandono...)
  },
  { timestamps: true }
);

survivorRunSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { open: true } });
survivorRunSchema.index({ userId: 1, day: 1 });

module.exports = mongoose.model('SurvivorRun', survivorRunSchema);
