// Lógica del minijuego "Expediciones de Cerditos": salida, resolución, cancelación y resultado.
const { EmbedBuilder } = require('discord.js');
const config = require('../config');
const User = require('../models/User');
const Expedition = require('../models/Expedition');
const { getUser, logLedger, removeCoinks, addCoinks, InsufficientFundsError } = require('../utils/economy');
const { randInt, pickRandom } = require('../utils/helpers');
const { t, tOr } = require('../utils/i18n');
const { itemLabel } = require('../utils/itemText');
const { withMedia } = require('../utils/media');
const events = require('./events');
const { KINDS: BOOST, KIND_IDS } = require('../data/boosts');
const { SHOP_PRICE } = require('../data/exclusive');
const { chargesOf } = require('./boosts');
const { EVENTS } = require('../data/events');
const { RARITIES, RARITY_INFO, ITEMS, ZONES, SLOTS, MAX_SURVIVAL, MAX_COINKS_PER_EXPEDITION, BOSS, CANCEL, rollItemId, gearBonus, perksOf, survivalOf, effectiveRevive } = require('../data/gameData');

/** Suma "en bruto" de los bonus equipados (solo informativa; la real depende de la zona: ver gearBonus). */
const equipmentBonus = (equipped) => SLOTS.reduce((sum, slot) => sum + (ITEMS[equipped?.[slot]]?.bonus || 0), 0);

/** Probabilidad de sobrevivir en una zona: base + equipo (normal × eficacia de zona + exclusivo) + efecto del evento. */
function computeSurvival(zone, equipped, eventDef = null) {
  return survivalOf(zone, equipped, eventDef);
}

function rollRarity(luck) {
  const weights = RARITIES.map((r, i) => RARITY_INFO[r].weight * Math.pow(luck, i));
  let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < RARITIES.length; i++) {
    roll -= weights[i];
    if (roll < 0) return RARITIES[i];
  }
  return RARITIES[0];
}

/**
 * Sortea el resultado.
 * Coinks = rareza × multiplicador de la zona × (1 + bonus del equipo + bonus del evento), con los bonus SUMADOS (no en cadena),
 * recortado al techo MAX_COINKS_PER_EXPEDITION. (La suerte de la zona solo cambia las probabilidades de rareza, no multiplica nada.)
 * Boosts con cargas (v7.17): `boosts.double` = x2 Coinks (extra máx. BOOST.double.maxExtra) · `boosts.luck` = más suerte de rareza y más drops de equipo.
 * v7.22: `shield` (+supervivencia y sin emboscada) · `gamble` (-supervivencia, +50 % Coinks) · `jackpot` (12 % de premio gordo). El extra de x2, apuesta y jackpot se SUMA
 * (no se encadena) y el total sigue limitado por MAX_COINKS_PER_EXPEDITION.
 * Si fracasa en una zona alta, el jefe puede emboscarlo (`ambush`): el robo se aplica a la cartera al resolver (ver resolveExpedition).
 */
function rollOutcome(zone, survivalBase, { perks, event, boosts = {} }) {
  const ceiling = Math.min(MAX_SURVIVAL, zone.maxSurvival);
  const survivalChance = Math.max(0.01, Math.min(ceiling, survivalBase + (boosts.shield ? BOOST.shield.survival : 0) + (boosts.gamble ? BOOST.gamble.survival : 0)));
  let survived = Math.random() < survivalChance;
  let revived = false;
  const revive = effectiveRevive(zone, survivalChance, perks.revive); // el techo de la zona incluye el perk de revivir
  if (!survived && revive > 0 && Math.random() < revive) { survived = true; revived = true; } // perk "revive"
  if (!survived) return { survived: false, revived: false, coinks: 0, rarity: null, itemId: null, eventItemId: null, ambush: !!zone.boss && !(boosts.shield && BOOST.shield.blockBoss) && Math.random() < BOSS.chance, survivalUsed: survivalChance };

  const rarity = rollRarity(zone.luck * (boosts.luck ? BOOST.luck.rarityMult : 1));
  const [min, max] = RARITY_INFO[rarity].coinks;
  const bonus = perks.loot + (event?.coinBonus || 0); // ADITIVO: +12% de equipo y +25% de evento = +37%, no x1.12 x1.25
  const coins = randInt(min, max) * zone.rewardMult * (1 + bonus) * (revived ? 0.5 : 1);
  const clamp = (n) => Math.min(MAX_COINKS_PER_EXPEDITION, Math.max(1, Math.round(n)));
  const exDouble = boosts.double ? Math.min(BOOST.double.maxExtra, coins * (BOOST.double.mult - 1)) : 0; // x2 con tope de extra
  const exGamble = boosts.gamble ? Math.min(BOOST.gamble.maxExtra, coins * (BOOST.gamble.mult - 1)) : 0;
  const jackpot = !!boosts.jackpot && Math.random() < BOOST.jackpot.chance;
  const exJackpot = jackpot ? Math.min(BOOST.jackpot.maxExtra, coins * (BOOST.jackpot.mult - 1)) : 0;
  const extra = exDouble + exGamble + exJackpot;
  const dropChance = Math.min(1, zone.dropChance + (boosts.luck ? BOOST.luck.dropBonus : 0));
  return {
    survived: true, revived, rarity, ambush: false,
    coinks: clamp(coins + extra),
    boostExtra: extra ? clamp(coins + extra) - clamp(coins) : 0, // Coinks extra que aportaron los boosts (para mostrarlos)
    extras: { double: Math.round(exDouble), gamble: Math.round(exGamble), jackpot: Math.round(exJackpot) }, jackpot, survivalUsed: survivalChance,
    itemId: Math.random() < dropChance ? rollItemId(rarity) : null,
    eventItemId: event && Math.random() < event.dropChance ? pickRandom(event.items) : null,
  };
}

/** Cuánto roba el jefe ahora mismo: BOSS.stealPct de la cartera, máximo BOSS.maxSteal. Si el saldo cambia mientras tanto, reintenta. */
const stealAmount = (balance) => Math.min(BOSS.maxSteal, Math.floor((balance || 0) * BOSS.stealPct));
async function applyBossTheft(exp, zone) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const user = await User.findOne({ discordId: exp.discordId }).select('coinks').lean();
    const amount = stealAmount(user?.coinks);
    if (amount < 1) return 0;
    try {
      await removeCoinks(exp.discordId, amount, { type: 'expedition_boss', reason: `Boss: ${zone.id}`, guildId: exp.guildId });
      return amount;
    } catch (err) {
      if (!(err instanceof InsufficientFundsError)) throw err; // gastó Coinks justo ahora: se recalcula con el saldo nuevo
    }
  }
  return 0;
}

const getOpenExpedition = (discordId) => Expedition.findOne({ discordId, open: true });

/** Despacha al cerdito fijando el equipo y el evento activo en ese momento. Lanza E11000 si ya hay una abierta. */
async function startExpedition({ discordId, guildId, channelId, zoneId, lang }) {
  const zone = ZONES[zoneId];
  if (!zone) throw new Error('Zona inválida');
  const user = await getUser(discordId);
  const equipped = Object.fromEntries(SLOTS.map((s) => [s, user.piggy.equipped?.[s] ?? null]));
  const active = await events.getActiveEvent(guildId);
  const now = Date.now();
  return Expedition.create({
    discordId, guildId, channelId, zoneId, lang,
    startedAt: new Date(now),
    endsAt: new Date(now + zone.durationMs),
    equipmentSnapshot: equipped,
    eventId: active?.def.id ?? null,
    survivalChance: computeSurvival(zone, equipped, active?.def),
  });
}

async function resolveExpedition(expId) {
  const exp = await Expedition.findOneAndUpdate({ _id: expId, status: 'active', endsAt: { $lte: new Date() } }, { status: 'resolving' }, { new: true });
  if (!exp) return null;

  const zone = ZONES[exp.zoneId];
  const eq = exp.equipmentSnapshot;
  const event = exp.eventId ? EVENTS[exp.eventId] : null;
  // Boosts con cargas: se aplican los que el usuario tenga ahora y se gasta 1 carga de cada uno EN LA MISMA actualización que el botín
  // (al volver, haya sobrevivido o no). Solo la resolución descuenta cargas y solo hay una expedición abierta por usuario: no hay carreras.
  const user = await User.findOne({ discordId: exp.discordId });
  const charges = chargesOf(user);
  const boosts = Object.fromEntries(KIND_IDS.map((k) => [k, charges[k] > 0]));
  const outcome = rollOutcome(zone, exp.survivalChance, { perks: perksOf(eq), event, boosts });
  outcome.boosts = boosts;
  outcome.boostsLeft = Object.fromEntries(KIND_IDS.map((k) => [k, boosts[k] ? charges[k] - 1 : charges[k]]));
  outcome.stolen = 0;
  if (outcome.ambush) outcome.stolen = await applyBossTheft(exp, zone).catch((e) => { console.error('[expediciones] robo del jefe:', e.message); return 0; });
  outcome.ambush = outcome.stolen > 0; // sin robo real (cartera casi vacía) no hay emboscada que contar

  // Desgaste: -1 uso a cada objeto exclusivo equipado (el equipo está bloqueado durante la expedición, así que sigue puesto).
  const set = {};
  const broken = [];
  const usesLeft = [];
  // Remache (boost mend): el objeto que más cuesta por uso (precio / usos máximos) se salva del desgaste de esta expedición.
  let mendSlot = null;
  if (boosts.mend) {
    const cost = (it) => (SHOP_PRICE[it.rarity] || 1500) / it.maxUses;
    for (const slot of SLOTS) {
      const it = ITEMS[eq?.[slot]];
      if (it?.maxUses && user?.piggy.equipped?.[slot] === eq[slot] && (mendSlot === null || cost(it) > cost(ITEMS[eq[mendSlot]]))) mendSlot = slot;
    }
    if (mendSlot) outcome.mended = eq[mendSlot];
  }
  for (const slot of SLOTS) {
    const id = eq?.[slot];
    const it = ITEMS[id];
    if (!it?.maxUses || user?.piggy.equipped?.[slot] !== id) continue;
    if (slot === mendSlot) continue; // protegido: no gasta uso
    const left = (user.piggy.equippedUses?.[slot] ?? it.maxUses) - 1;
    if (left <= 0) {
      set[`piggy.equipped.${slot}`] = null;
      set[`piggy.equippedUses.${slot}`] = null;
      broken.push(id);
    } else {
      set[`piggy.equippedUses.${slot}`] = left;
      usesLeft.push({ id, left });
    }
  }

  const update = { $inc: { 'piggy.stats.expeditions': 1, [outcome.survived ? 'piggy.stats.survived' : 'piggy.stats.deaths']: 1 } };
  if (Object.keys(set).length) update.$set = set;
  for (const k of Object.keys(boosts)) if (boosts[k]) update.$inc[`piggy.boosts.${k}`] = -1;
  if (outcome.survived) {
    update.$inc.coinks = outcome.coinks;
    update.$inc.monthlyCoinks = outcome.coinks; // contador del leaderboard mensual (no es saldo)
    update.$inc['piggy.stats.totalLoot'] = outcome.coinks;
    const drops = [];
    if (outcome.itemId) drops.push({ itemId: outcome.itemId });
    if (outcome.eventItemId) drops.push({ itemId: outcome.eventItemId, usesLeft: ITEMS[outcome.eventItemId].maxUses });
    if (drops.length) update.$push = { 'piggy.inventory': { $each: drops } }; // un solo $push: dos sobre el mismo campo chocan
  }
  await User.updateOne({ discordId: exp.discordId }, update);
  if (outcome.survived) logLedger({ type: 'expedition', toId: exp.discordId, amount: outcome.coinks, reason: `Expedition: ${exp.zoneId}`, guildId: exp.guildId });

  await Expedition.updateOne(
    { _id: exp._id },
    { status: 'completed', open: false, completedAt: new Date(), result: { survived: outcome.survived, revived: outcome.revived, coinks: outcome.coinks, stolen: outcome.stolen, rarity: outcome.rarity, droppedItem: outcome.itemId, eventItem: outcome.eventItemId, broken } }
  );
  return { exp, outcome: { ...outcome, broken, usesLeft } };
}

const recoverStuckExpeditions = () => Expedition.updateMany({ status: 'resolving' }, { status: 'active' });

// ---------------- CANCELAR ----------------
/** Coste de cancelar: más barato cuanto antes lo hagas (p. ej. porque olvidaste equipar algo). */
function cancelCost(zone, exp, now = Date.now()) {
  const elapsed = Math.max(0, Math.min(1, (now - exp.startedAt.getTime()) / zone.durationMs));
  const factor = CANCEL.minFraction + (1 - CANCEL.minFraction) * elapsed;
  return Math.max(CANCEL.minFee, Math.round(CANCEL.feePerMult * zone.rewardMult * factor));
}

/**
 * Cancela la expedición abierta. Orden seguro: cobrar (atómico) -> marcar cancelada (solo si sigue activa);
 * si ya se resolvió/terminó en ese instante, se devuelve el cobro. El cerdito vuelve sin botín y sin gastar usos.
 */
async function cancelExpedition(discordId, guildId, { dryRun = false } = {}) {
  const exp = await getOpenExpedition(discordId);
  if (!exp) return { ok: false, reason: 'none' };
  if (exp.status !== 'active' || exp.endsAt <= new Date()) return { ok: false, reason: 'finished' };
  const zone = ZONES[exp.zoneId];
  const cost = cancelCost(zone, exp);
  if (dryRun) return { ok: true, exp, zone, cost };

  try {
    await removeCoinks(discordId, cost, { type: 'expedition_cancel', reason: exp.zoneId, guildId });
  } catch (err) {
    if (err instanceof InsufficientFundsError) return { ok: false, reason: 'funds', cost };
    throw err;
  }
  const claimed = await Expedition.findOneAndUpdate(
    { _id: exp._id, status: 'active', endsAt: { $gt: new Date() } },
    { status: 'cancelled', open: false, completedAt: new Date() },
    { new: true }
  );
  if (!claimed) {
    await addCoinks(discordId, cost, { type: 'expedition_cancel_refund', reason: exp.zoneId, guildId });
    return { ok: false, reason: 'finished' };
  }
  return { ok: true, exp: claimed, zone, cost };
}

// ---------------- RESULTADO ----------------
function buildResultEmbed(exp, outcome) {
  const L = exp.lang || config.defaultLang;
  const zone = ZONES[exp.zoneId];
  const embed = new EmbedBuilder().setTitle(t(L, 'expedition.return.title', { emoji: zone.emoji, zone: t(L, `zone.${zone.id}.name`) }));
  const event = exp.eventId ? EVENTS[exp.eventId] : null;
  if (event) embed.setFooter({ text: t(L, 'expedition.eventFooter', { emoji: event.emoji, event: t(L, `event.${event.id}.name`) }) });

  const extras = (e) => {
    if (outcome.broken?.length) e.addFields({ name: t(L, 'expedition.return.broken'), value: outcome.broken.map((id) => `🔧 ${itemLabel(L, id)}`).join('\n') });
    if (outcome.usesLeft?.length) e.addFields({ name: t(L, 'expedition.return.uses'), value: outcome.usesLeft.map((u) => itemLabel(L, u.id, u.left)).join('\n') });
    const bl = [];
    const fm = (n) => (n || 0).toLocaleString('en-US');
    const left = outcome.boostsLeft || {};
    if (outcome.boosts?.double) bl.push(t(L, 'expedition.return.boostDouble', { coins: fm(outcome.extras?.double ?? outcome.boostExtra), left: left.double }));
    if (outcome.boosts?.luck) bl.push(t(L, 'expedition.return.boostLuck', { left: left.luck }));
    if (outcome.boosts?.shield) bl.push(t(L, 'expedition.return.boostShield', { left: left.shield }));
    if (outcome.boosts?.gamble) bl.push(t(L, outcome.survived ? 'expedition.return.boostGambleWin' : 'expedition.return.boostGambleLose', { coins: fm(outcome.extras?.gamble), left: left.gamble }));
    if (outcome.boosts?.mend) bl.push(outcome.mended ? t(L, 'expedition.return.boostMend', { item: itemLabel(L, outcome.mended), left: left.mend }) : t(L, 'expedition.return.boostMendNone', { left: left.mend }));
    if (outcome.boosts?.jackpot) bl.push(outcome.jackpot ? t(L, 'expedition.return.boostJackpotHit', { coins: fm(outcome.extras?.jackpot), left: left.jackpot }) : t(L, 'expedition.return.boostJackpot', { left: left.jackpot }));
    if (bl.length) e.addFields({ name: t(L, 'expedition.return.boosts'), value: bl.join('\n') });
  };

  if (!outcome.survived) {
    embed.setColor(0xe74c3c).setDescription(`💀 ${tOr(L, [`expedition.death.${zone.id}`, 'expedition.death.default'])}`);
    if (outcome.stolen > 0) {
      embed.setColor(0x8e0000).addFields({ name: t(L, 'expedition.return.stolen'), value: `🪙 -${outcome.stolen.toLocaleString('en-US')}\n${t(L, `expedition.boss.${zone.id}`, { coins: outcome.stolen.toLocaleString('en-US') })}` });
    }
    extras(embed);
    return { embed, ...withMedia(embed, [`expedition.die.${zone.id}`, 'expedition.die']) };
  }

  const r = RARITY_INFO[outcome.rarity];
  embed.setColor(r.color)
    .setDescription(
      `${tOr(L, [`expedition.survive.${zone.id}`, 'expedition.survive.default'])}\n\n` +
        (outcome.revived ? `${t(L, 'expedition.revived')}\n` : '') +
        t(L, 'expedition.return.loot', { rarity: `${r.emoji} ${t(L, `rarity.${outcome.rarity}`)}` })
    )
    .addFields({ name: t(L, 'expedition.return.coinks'), value: `🪙 +${outcome.coinks.toLocaleString('en-US')}`, inline: true });
  if (outcome.itemId) embed.addFields({ name: t(L, 'expedition.return.item'), value: itemLabel(L, outcome.itemId), inline: true });
  if (outcome.eventItemId) embed.addFields({ name: `${RARITY_INFO.event.emoji} ${t(L, 'expedition.return.eventItem')}`, value: itemLabel(L, outcome.eventItemId, ITEMS[outcome.eventItemId].maxUses) });
  extras(embed);
  return { embed, ...withMedia(embed, [`expedition.survive.${zone.id}.${outcome.rarity}`, `expedition.survive.${zone.id}`, `expedition.survive.${outcome.rarity}`, 'expedition.survive']) };
}

async function notifyResult(client, exp, outcome) {
  const { embed, files } = buildResultEmbed(exp, outcome);
  const payload = { content: `<@${exp.discordId}>`, embeds: [embed], files, allowedMentions: { users: [exp.discordId] } };
  try {
    const channel = await client.channels.fetch(exp.channelId);
    await channel.send(payload);
  } catch {
    const user = await client.users.fetch(exp.discordId).catch(() => null);
    await user?.send({ embeds: [embed], files }).catch(() => {});
  }
  // Premio de evento: anuncio público con mención en el canal de eventos.
  if (outcome.eventItemId) await events.announcePrize(client, exp, outcome.eventItemId).catch((e) => console.error('[eventos] anuncio de premio:', e.message));
}

module.exports = {
  equipmentBonus, computeSurvival, rollOutcome, getOpenExpedition, startExpedition, resolveExpedition,
  recoverStuckExpeditions, cancelCost, cancelExpedition, notifyResult,
};
