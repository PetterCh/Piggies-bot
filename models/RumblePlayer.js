const mongoose = require('mongoose');

// Participante de una partida. Entrada atómica: se crea al pagar; `counted` pasa a true cuando el pozo/contador de la partida lo incluye.
const playerSchema = new mongoose.Schema(
  {
    runId: { type: mongoose.Schema.Types.ObjectId, required: true },
    userId: { type: String, required: true },
    paid: { type: Number, default: 0 },
    counted: { type: Boolean, default: false },
    refunded: { type: Boolean, default: false },
    consumed: { type: Boolean, default: false }, // cargas/usos ya gastados al iniciar
    // Foto del equipo al iniciar (para auditar y narrar): fuerza final = 1 + bonus (con tope)
    power: { type: Number, default: 1 },
    gear: { type: [String], default: [] }, // ids de ítems equipados
    boosts: { type: [String], default: [] }, // boosts con carga aplicados
    mended: { type: String, default: null }, // ítem salvado del desgaste por el Remache
  },
  { timestamps: true }
);
playerSchema.index({ runId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('RumblePlayer', playerSchema);
