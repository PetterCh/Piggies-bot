const mongoose = require('mongoose');

// Tickets de un usuario en una Lootbox Especial (un documento por usuario y caja).
const entrySchema = new mongoose.Schema(
  {
    lootboxId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: String, required: true },
    tickets: { type: Number, default: 0, min: 0 },
    paid: { type: Number, default: 0, min: 0 }, // Coinks pagados en total (para reembolsar si se cancela)
    refunded: { type: Boolean, default: false },
  },
  { timestamps: true }
);
entrySchema.index({ lootboxId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('SpecialLootboxEntry', entrySchema);
