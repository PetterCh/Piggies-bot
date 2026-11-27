// /survivor — Genera tu enlace PERSONAL (firmado y temporal) a Piggy Survivor. Independiente del resto del bot.
const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { publicBaseUrl } = require('../../web/piggies');
const { createLinkToken } = require('../../web/arcade/auth');
const { LIMITS } = require('../../web/survivor/service');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('survivor')
    .setDescription('Juega Piggy Survivor (supervivencia con jefe final) con tu enlace personal')
    .setDMPermission(false)
    .addIntegerOption((o) => o.setName('piggie').setDescription('ID del Piggie (ej. 150)').setMinValue(1).setMaxValue(999999)),

  async execute(interaction) {
    const t = interaction.t;
    const base = publicBaseUrl();
    if (!base) return interaction.reply({ content: t('arcade.noWeb'), flags: MessageFlags.Ephemeral });
    const token = createLinkToken({
      id: interaction.user.id,
      name: interaction.member?.displayName || interaction.user.globalName || interaction.user.username,
      avatar: interaction.user.displayAvatarURL({ extension: 'png', size: 64 }),
      guildId: interaction.guildId,
    });
    const pid = interaction.options.getInteger('piggie'); // opcional: juega con el sprite de ese Piggie
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${base}/survivor/enter?t=${token}${pid ? `&p=${pid}` : ''}`).setLabel(t('survivor.button')),
    );
    return interaction.reply({ content: t('survivor.intro', { fee: LIMITS.entry.toLocaleString('es'), runs: LIMITS.dailyRuns, cap: LIMITS.dailyCap.toLocaleString('es') }), components: [row], flags: MessageFlags.Ephemeral });
  },
};
