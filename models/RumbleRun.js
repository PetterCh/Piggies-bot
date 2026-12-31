const mongoose = require('mongoose');

// Una partida de Piggy Rumble. status: lobby -> starting -> running -> finished | cancelled
// El plan completo de eliminaciones se calcula y guarda al iniciar (auditable); el motor solo lo va publicando por bloques
// y guarda `cursor`, así que tras un reinicio continúa exactamente donde se quedó.
const elimSchema = new mongoose.Schema({
  userId: String, killerId: String, // quien remata (puede ser null: caída por trampa)
  cause: String, variant: Number, weapon: { type: String, default: null }, // arma del que remata (id de ítem)
  // clave del texto humorístico y variante
  saved: { type: String, default: null }, // 'shield' | 'revive' | null: bloqueó una eliminación (solo narrativa)
  place: Number, // puesto final (2 = subcampeón...)
}, { _id: false });

const runSchema = new mongoose.Schema(
  {
    guildId: { type: String, required: true, index: true },
    channelId: { type: String, required: true },
    pingRoleId: { type: String, default: null }, // rol a mencionar al abrir el lobby (copiado de la config al crearlo)
    messageId: { type: String, default: null }, // mensaje del lobby
    lang: { type: String, default: 'es' },
    status: { type: String, enum: ['lobby', 'starting', 'running', 'finished', 'cancelled'], default: 'lobby', index: true },
    reason: { type: String, default: null }, // por qué se canceló: 'min' | 'admin'
    source: { type: String, default: 'auto' }, // auto | manual
    entryFee: { type: Number, required: true },
    minPlayers: { type: Number, required: true },
    maxPlayers: { type: Number, required: true },
    modifier: { type: String, default: 'none' },
    lobbyEndsAt: { type: Date, required: true },
    pool: { type: Number, default: 0 }, // suma de entradas
    playerCount: { type: Number, default: 0 },
    multWeights: { type: String, default: '' },
    maxMultiplierPool: { type: Number, default: 0 },
    nftSlots: { type: [{ place: Number, label: String, _id: false }], default: [] },
    crypto: { type: { place: Number, amount: String, network: String, note: String, _id: false }, default: null },
    // motor
    lockUntil: { type: Date, default: null },
    plan: { type: [[elimSchema]], default: [] }, // plan[r] = eliminados de la ronda r
    aliveAtStart: { type: Number, default: 0 },
    cursor: { type: Number, default: 0 }, // rondas ya publicadas
    progressMessageId: { type: String, default: null },
    // resultado + auditoría
    winnerId: { type: String, default: null },
    multiplier: { type: Number, default: null },
    payout: { type: Number, default: 0 },
    capped: { type: Boolean, default: false },
    multDraw: { type: mongoose.Schema.Types.Mixed, default: null }, // tirada del multiplicador (pesos, tirada, rango)
    draw: { type: mongoose.Schema.Types.Mixed, default: null }, // snapshot de fuerzas, tirada ponderada y tirada del multiplicador
    payoutDone: { type: Boolean, default: false },
    announced: { type: Boolean, default: false },
    refundDone: { type: Boolean, default: false },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('RumbleRun', runSchema);
