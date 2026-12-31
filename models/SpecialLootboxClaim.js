const mongoose = require('mongoose');

// Premios NFT / cripto de una Lootbox Especial: el bot NO los envía, deja el registro pendiente para entrega manual del admin.
//   pending -> (el ganador pulsa "Reclamar" y da su wallet) requested -> (admin) delivered | cancelled
const claimSchema = new mongoose.Schema(
  {
    lootboxId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    guildId: { type: String, required: true, index: true },
    place: { type: Number, required: true },
    userId: { type: String, required: true, index: true },
    kind: { type: String, enum: ['nft', 'crypto'], required: true },
    source: { type: String, default: 'lootbox', index: true }, // 'lootbox' | 'rumble' (el flujo de reclamo es el mismo)
    label: { type: String, default: '' }, // "Piggies #150" / "0.5 ETH (Ronin)"
    note: { type: String, default: '' },
    walletHint: { type: String, default: null }, // wallet vinculada con el bot (solo referencia)
    wallet: { type: String, default: null }, // wallet indicada por el ganador al reclamar
    status: { type: String, enum: ['pending', 'requested', 'delivered', 'cancelled'], default: 'pending', index: true },
    requestedAt: { type: Date, default: null },
    deliveredBy: { type: String, default: null },
    deliveredAt: { type: Date, default: null },
    txHash: { type: String, default: null },
    adminNote: { type: String, default: '' },
  },
  { timestamps: true }
);
claimSchema.index({ lootboxId: 1, place: 1, kind: 1 }, { unique: true });

module.exports = mongoose.model('SpecialLootboxClaim', claimSchema);
