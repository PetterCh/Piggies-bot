// Plantillas de la Lootbox Especial: guardar la configuración de una caja, listarla, borrarla y crear una caja nueva en 1 clic.
const config = require('../config');
const SpecialLootbox = require('../models/SpecialLootbox');
const Template = require('../models/SpecialLootboxTemplate');
const slb = require('./specialLootbox');

const MAX = config.specialLootbox.maxTemplates;
const keyOf = (name) => String(name || '').trim().toLowerCase();

const list = (guildId) => Template.find({ guildId }).select('-imageData').sort({ name: 1 }).limit(MAX + 5).lean();
const get = (id, guildId) => Template.findOne({ _id: id, guildId }).select('-imageData').lean();

/** Guarda (o actualiza si ya existe una con ese nombre) la configuración de una caja como plantilla. Devuelve { tpl, created }. */
async function saveFromBox(boxId, name, userId) {
  const box = await SpecialLootbox.findById(boxId).select('+imageData').lean();
  if (!box) throw new slb.SlbError('notFound');
  const clean = String(name || '').trim().slice(0, 80);
  if (!clean) throw new slb.SlbError('name');
  const data = {
    name: clean, nameKey: keyOf(clean), lang: box.lang, description: box.description || '', basePool: box.basePool, curveBp: box.curveBp, entryFee: box.entryFee,
    maxTickets: box.maxTickets, durationMs: box.durationMs, notify1h: box.notify1h, notify30m: box.notify30m, channelId: box.channelId,
    noticeChannelId: box.noticeChannelId || null, pingRoleId: box.pingRoleId || null, imageUrl: box.imageUrl || null,
    imageType: box.imageType || null, nftSlots: (box.nftSlots || []).map((s) => ({ place: s.place, label: s.label })),
    crypto: box.crypto ? { place: box.crypto.place || 1, amount: box.crypto.amount, network: box.crypto.network, note: box.crypto.note } : null,
  };
  if (box.imageType && box.imageData) data.imageData = Buffer.from(box.imageData.buffer || box.imageData); else data.imageData = undefined;
  const existing = await Template.findOne({ guildId: box.guildId, nameKey: data.nameKey }).select('_id');
  if (existing) {
    const tpl = await Template.findOneAndUpdate({ _id: existing._id }, { $set: { ...data, imageData: data.imageData ?? null } }, { new: true }).select('-imageData');
    return { tpl, created: false };
  }
  if ((await Template.countDocuments({ guildId: box.guildId })) >= MAX) throw new slb.SlbError('tplLimit', { max: MAX });
  const tpl = await Template.create({ ...data, guildId: box.guildId, createdBy: userId });
  return { tpl, created: true };
}

async function remove(id, guildId) {
  const r = await Template.findOneAndDelete({ _id: id, guildId }).select('name');
  if (!r) throw new slb.SlbError('tplNotFound');
  return r;
}

/** Crea una caja (borrador) a partir de una plantilla. `channelId` sustituye al canal guardado si la plantilla no tiene uno. */
async function createBox(id, { guildId, channelId, createdBy, lang }) {
  const tpl = await Template.findOne({ _id: id, guildId }).select('+imageData');
  if (!tpl) throw new slb.SlbError('tplNotFound');
  const t = tpl.toObject ? tpl.toObject() : tpl;
  const nft = {};
  for (const s of t.nftSlots || []) nft[`nft${s.place}`] = s.label;
  return slb.create({
    guildId, channelId: t.channelId || channelId, createdBy, lang: t.lang || lang, name: t.name, description: t.description, durationMs: t.durationMs,
    basePool: t.basePool, entryFee: t.entryFee, maxTickets: t.maxTickets, curveBp: t.curveBp, imageUrl: t.imageUrl || undefined,
    image: t.imageType && t.imageData ? { data: Buffer.from(t.imageData.buffer || t.imageData), type: t.imageType } : undefined,
    noticeChannelId: t.noticeChannelId || undefined, pingRoleId: t.pingRoleId || undefined, notify1h: t.notify1h, notify30m: t.notify30m, ...nft,
    ...(t.crypto?.amount ? { cryptoAmount: t.crypto.amount, cryptoNetwork: t.crypto.network, cryptoNote: t.crypto.note, cryptoPlace: t.crypto.place } : {}),
  });
}

module.exports = { list, get, saveFromBox, remove, createBox, MAX };
