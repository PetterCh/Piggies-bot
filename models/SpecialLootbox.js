const mongoose = require('mongoose');

// Lootbox Especial (solo admin). Todo el estado vive en MongoDB: sobrevive a reinicios (Railway).
//   totalPool = basePool + entriesPool (no se guarda: se calcula).
//   status: draft (borrador) -> open (entradas abiertas) -> drawing (cerrada, sorteando) -> drawn (ganadores guardados) | cancelled
const winnerSchema = new mongoose.Schema({
  place: { type: Number, required: true },
  userId: { type: String, required: true },
  tickets: { type: Number, default: 1 },
  coinks: { type: Number, default: 0 },
  paidAt: { type: Date, default: null }, // se marca ANTES de acreditar (si falla se desmarca): un puesto cobra una sola vez
}, { _id: false });

const specialLootboxSchema = new mongoose.Schema(
  {
    guildId: { type: String, required: true, index: true },
    channelId: { type: String, required: true }, // donde se publica la lootbox
    messageId: { type: String, default: null },
    noticeChannelId: { type: String, default: null }, // avisos de 1 h / 30 min (por defecto, channelId)
    pingRoleId: { type: String, default: null },
    createdBy: { type: String, required: true },
    lang: { type: String, enum: ['es', 'en'], default: () => require('../config').defaultLang },

    name: { type: String, required: true, maxlength: 80 },
    description: { type: String, default: '', maxlength: 400 },
    imageUrl: { type: String, default: null }, // https:// (validada). Si se subió un adjunto, ver imageData
    imageData: { type: Buffer, default: undefined, select: false }, // adjunto guardado en MongoDB (se sirve en /slb/img/<id>)
    imageType: { type: String, default: null },
    imageRev: { type: Number, default: 0 },

    status: { type: String, enum: ['draft', 'open', 'drawing', 'drawn', 'cancelled'], default: 'draft', index: true },
    durationMs: { type: Number, required: true },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null, index: true },
    closedAt: { type: Date, default: null },

    // Pozo
    basePool: { type: Number, default: 0, min: 0 },
    entriesPool: { type: Number, default: 0, min: 0 },
    totalTickets: { type: Number, default: 0, min: 0 },
    participants: { type: Number, default: 0, min: 0 },
    entryFee: { type: Number, default: 0, min: 0 }, // 0 = gratis
    maxTickets: { type: Number, default: 1, min: 1 }, // por usuario (1 = una sola entrada)

    // Reparto Top 5 en puntos básicos (suman 10000)
    curveBp: { type: [Number], default: [4000, 2500, 1500, 1200, 800] },
    nftSlots: { type: [new mongoose.Schema({ place: Number, label: String }, { _id: false })], default: [] }, // solo puestos 1-3
    crypto: {
      type: new mongoose.Schema({ place: { type: Number, default: 1 }, amount: String, network: String, note: String }, { _id: false }),
      default: null,
    },

    // Avisos automáticos (banderas persistentes: no se repiten tras un reinicio)
    notify1h: { type: Boolean, default: true },
    notify30m: { type: Boolean, default: true },
    notified1h: { type: Boolean, default: false },
    notified30m: { type: Boolean, default: false },

    // Sorteo auditable
    draw: { type: mongoose.Schema.Types.Mixed, default: null },
    winners: { type: [winnerSchema], default: [] },
    payoutDone: { type: Boolean, default: false },
    announced: { type: Boolean, default: false },
    announceClaimedAt: { type: Date, default: null },
    adminNotified: { type: Boolean, default: false },
    refundDone: { type: Boolean, default: false },
  },
  { timestamps: true }
);
specialLootboxSchema.index({ status: 1, endsAt: 1 });

module.exports = mongoose.model('SpecialLootbox', specialLootboxSchema);
