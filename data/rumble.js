// Piggy Rumble Royale — datos: modificadores rotativos y textos de eliminación (humor porcino). Todo en ES/EN.
// Los modificadores solo mueven un poco el ambiente; el equipo y los boosts siempre quedan limitados por RUMBLE_MAX_BONUS.
//  gearFactor: multiplica el bonus del equipo · boostFactor: multiplica el de los boosts · shieldBlocks: veces que un Escudo (boost) tapa una eliminación
//  maxRounds: ritmo de la partida · spread: <1 comprime las fuerzas (más azar) · multBoost: peso extra a los multiplicadores >= 5x (inflación controlada)
const MODIFIERS = {
  none: { emoji: '🐷', gearFactor: 1, boostFactor: 1, shieldBlocks: 1, spread: 1, multBoost: 1 },
  mud: { emoji: '🟤', gearFactor: 0.5, boostFactor: 1, shieldBlocks: 1, spread: 1, multBoost: 1 },
  arsenal: { emoji: '⚔️', gearFactor: 1.25, boostFactor: 1, shieldBlocks: 1, spread: 1, multBoost: 1 },
  ham: { emoji: '🍖', gearFactor: 1, boostFactor: 1.2, shieldBlocks: 2, spread: 1, multBoost: 1 },
  storm: { emoji: '⛈️', gearFactor: 1, boostFactor: 1, shieldBlocks: 1, spread: 0.5, multBoost: 1 },
  truffle: { emoji: '🍄', gearFactor: 1, boostFactor: 1, shieldBlocks: 1, spread: 1, multBoost: 1, maxRounds: 4 },
  golden: { emoji: '🌟', gearFactor: 1, boostFactor: 1, shieldBlocks: 1, spread: 1, multBoost: 1.3 },
};
const MODIFIER_IDS = Object.keys(MODIFIERS).filter((k) => k !== 'none');
const NAMES = {
  es: {
    none: ['Clásico', 'Sin reglas especiales.'],
    mud: ['Lodazal Profundo', 'El barro iguala a todos: el equipo pesa la mitad.'],
    arsenal: ['Armería Abierta', 'Armas y armaduras brillan un 25 % más (con el mismo tope).'],
    ham: ['Jamón Blindado', 'Los Escudos aguantan DOS golpes.'],
    storm: ['Tormenta de Chapuzones', 'Todo se vuelve más azaroso: las diferencias de fuerza se reducen.'],
    truffle: ['Fiebre de Trufas', 'Partida exprés: pocas rondas y mucho caos.'],
    golden: ['Cerdo de Oro', 'Los multiplicadores altos son un pelín más probables.'],
  },
  en: {
    none: ['Classic', 'No special rules.'],
    mud: ['Deep Mudhole', 'Mud evens everyone out: gear counts half.'],
    arsenal: ['Open Armory', 'Weapons and armor shine 25% more (same cap).'],
    ham: ['Armored Ham', 'Shields can take TWO hits.'],
    storm: ['Splash Storm', 'Everything gets more random: strength gaps shrink.'],
    truffle: ['Truffle Fever', 'Express match: few rounds and lots of chaos.'],
    golden: ['Golden Pig', 'High multipliers are slightly more likely.'],
  },
};

// Plantillas: {a} víctima · {b} quien remata · {w} arma. Varias variantes por causa; se elige con `variant` (guardada en el plan).
const TEXTS = {
  es: {
    mud: ['{a} se hundió en el lodazal hasta que solo quedó la colita.', '{a} resbaló en el barro y se fue de panza al fondo del charco.', '{a} confundió el lodo con un spa… y no salió.', '{a} se quedó pegado en el barro buscando una trufa que no existía.'],
    splash: ['{a} se lanzó a un chapuzón épico en un charco de dos centímetros.', '{a} hizo una bomba en el estanque y se llevó a sí mismo por delante.', '{a} nadó tan feliz que la corriente se lo llevó. Adiós, chapoteador.', '{a} saltó al río “para refrescarse” y no volvió.'],
    truffle: ['{a} se distrajo olfateando una trufa y {b} lo sacó de la arena.', '{b} le robó la trufa a {a} y de paso la ronda.', '{a} escarbaba su tesoro cuando {b} le dio un empujoncito fatal.', '{b} puso una trufa falsa y {a} cayó redondito.'],
    betray: ['{b} traicionó a {a} por un puñado de bellotas.', '{a} confió en {b}… error de cerdito novato.', '“Somos aliados”, dijo {b}. Dos segundos después, {a} fuera.', '{b} le susurró “buen cerdito” a {a} y lo lanzó al barranco.'],
    weapon: ['{b} remató a {a} con {w}.', '{w} de {b} fue demasiado para {a}. ¡Oink final!', '{a} no vio venir {w} de {b}.', 'Con {w}, {b} dejó a {a} viendo estrellitas.'],
    shield: ['🍖 ¡El escudo de jamón de {a} paró el golpe de {b}!', '🍖 {b} le dio a {a}… pero el jamón blindado aguantó. ¡Sigue en pie!', '🍖 {a} se tapó con su escudo y {b} se quedó con las ganas.'],
    revive: ['✨ {a} fue eliminado… ¡pero resucitó con un gruñido!', '✨ {b} creyó que había acabado con {a}. ¡Sorpresa, revivió!', '✨ El amuleto de {a} lo trajo de vuelta del barro.'],
    gamble: ['🎲 {a} apostó todo a una jugada arriesgada… y el lodo se lo tragó.', '🎲 {a} se pasó de valiente: la apuesta salió muy mal.'],
  },
  en: {
    mud: ['{a} sank into the mudhole until only the little tail was left.', '{a} slipped on the mud and belly-flopped to the bottom.', '{a} mistook the mud for a spa… and never got out.', '{a} got stuck in the mud sniffing for a truffle that never existed.'],
    splash: ['{a} took an epic plunge into a two-centimeter puddle.', '{a} cannonballed into the pond and took themselves out.', '{a} swam so happily the current carried them away. Bye, splasher.', '{a} jumped in the river “to cool off” and never came back.'],
    truffle: ['{a} got distracted sniffing a truffle and {b} kicked them out of the arena.', '{b} stole {a}\'s truffle and the round along with it.', '{a} was digging up treasure when {b} gave a fatal little nudge.', '{b} planted a fake truffle and {a} fell for it.'],
    betray: ['{b} betrayed {a} for a handful of acorns.', '{a} trusted {b}… rookie piglet mistake.', '“We\'re allies,” said {b}. Two seconds later, {a} was out.', '{b} whispered “good piggy” to {a} and tossed them off the cliff.'],
    weapon: ['{b} finished off {a} with {w}.', '{b}\'s {w} was too much for {a}. Final oink!', '{a} never saw {b}\'s {w} coming.', 'With {w}, {b} left {a} seeing little stars.'],
    shield: ['🍖 {a}\'s ham shield stopped {b}\'s blow!', '🍖 {b} hit {a}… but the armored ham held. Still standing!', '🍖 {a} ducked behind the shield and {b} was left empty-handed.'],
    revive: ['✨ {a} was eliminated… but came back with a snort!', '✨ {b} thought {a} was done. Surprise, revived!', '✨ {a}\'s charm pulled them back from the mud.'],
    gamble: ['🎲 {a} bet everything on a risky move… and the mud swallowed them.', '🎲 {a} was too brave: the gamble went terribly wrong.'],
  },
};

module.exports = { MODIFIERS, MODIFIER_IDS, NAMES, TEXTS };
