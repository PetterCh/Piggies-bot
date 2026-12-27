const mongoose = require('mongoose');

// Plantilla de Lootbox Especial: guarda la configuración de un sorteo recurrente para lanzarlo en 1 clic.
const templateSchema = new mongoose.Schema(
  {
    guildId: { type: String, required: true, index: true },
    name: { type: String, required: true, maxlength: 80 },
    nameKey: { type: String, required: true }, // name en minúsculas: una plantilla por nombre y servidor
    createdBy: { type: String, required: true },
    lang: { type: String, enum: ['es', 'en'], default: 'es' },

    description: { type: String, default: '', maxlength: 400 },
    basePool: { type: Number, default: 0, min: 0 },
    curveBp: { type: [Number], default: [4000, 2500, 1500, 1200, 800] },
    entryFee: { type: Number, default: 0, min: 0 },
    maxTickets: { type: Number, default: 1, min: 1 },
    durationMs: { type: Number, required: true },
    notify1h: { type: Boolean, default: true },
    notify30m: { type: Boolean, default: true },
    channelId: { type: String, default: null }, // canal de publicación por defecto
    noticeChannelId: { type: String, default: null },
    pingRoleId: { type: String, default: null },

    imageUrl: { type: String, default: null },
    imageData: { type: Buffer, default: undefined, select: false },
    imageType: { type: String, default: null },

    nftSlots: { type: [new mongoose.Schema({ place: Number, label: String }, { _id: false })], default: [] },
    crypto: { type: new mongoose.Schema({ place: { type: Number, default: 1 }, amount: String, network: String, note: String }, { _id: false }), default: null },
  },
  { timestamps: true }
);
templateSchema.index({ guildId: 1, nameKey: 1 }, { unique: true });

module.exports = mongoose.model('SpecialLootboxTemplate', templateSchema);
