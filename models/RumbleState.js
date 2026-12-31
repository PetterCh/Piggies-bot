const mongoose = require('mongoose');

// Estado del ciclo automático de Piggy Rumble (1 documento por servidor). Sobrevive a reinicios en Railway:
// nextSpawnAt / windowIndex / activeRunId / paused viven aquí, así que un reinicio ni pierde ni duplica partidas.
const stateSchema = new mongoose.Schema(
  {
    guildId: { type: String, required: true, unique: true },
    paused: { type: Boolean, default: false },
    nextSpawnAt: { type: Date, default: null }, // cuándo se abre el próximo lobby automático
    noticeAt: { type: Date, default: null }, // cuándo se envía el aviso previo
    noticeSent: { type: Boolean, default: false },
    windowDay: { type: Number, default: -1 }, // día local (nº de días desde 1970) de la ventana usada
    windowIndex: { type: Number, default: -1 }, // ventana (de RUMBLE_WINDOWS) a la que corresponde nextSpawnAt
    activeRunId: { type: mongoose.Schema.Types.ObjectId, default: null }, // lobby/partida en curso (solo una a la vez)
    lastModifier: { type: String, default: null },
    lang: { type: String, default: 'es' },
    // Ajustes del panel (null = valor por defecto del .env)
    cfg: {
      entryFee: { type: Number, default: null },
      minPlayers: { type: Number, default: null },
      maxPlayers: { type: Number, default: null },
      lobbyMs: { type: Number, default: null },
      noticeMs: { type: Number, default: null },
      windows: { type: String, default: null },
      modifier: { type: String, default: null },
      multWeights: { type: String, default: null },
      maxMultiplierPool: { type: Number, default: null },
      channelId: { type: String, default: null }, // canal público (null = RUMBLE_CHANNEL_ID)
      pingRoleId: { type: String, default: null }, // rol de ping (null = RUMBLE_PING_ROLE_ID; '' = sin ping a propósito)
      // premios extra opcionales (se copian a cada partida al abrir el lobby)
      nftSlots: { type: [{ place: Number, label: String, _id: false }], default: [] },
      crypto: { type: { place: Number, amount: String, network: String, note: String, _id: false }, default: null },
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('RumbleState', stateSchema);
