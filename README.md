# 🪙 Coinks Bot v7.4

## Novedades v7.28 — 📍 Canal / Ping del Rumble desde el panel
- Botón **📍 Canal / Ping** en `/rumble-panel`: selector de canal (solo texto) + selector de rol + **Quitar ping**. Se guarda en MongoDB y aplica a los próximos lobbies y avisos sin reiniciar. `RUMBLE_CHANNEL_ID` / `RUMBLE_PING_ROLE_ID` solo son el valor por defecto si no hay nada en la BD. 📊 Estado muestra canal y ping actuales.

## Novedades v7.27 — 🐷 Piggy Rumble Royale
- **`/rumble-panel`** (admin, mismo criterio que la Lootbox Especial: `SPECIAL_LOOTBOX_ADMIN_IDS` o admins del bot): panel privado con ⚙️ Configurar (entrada, mín/máx, lobby, aviso previo, ventanas, modificador, pesos del multiplicador y tope), 🏆 Premios extra (NFT puestos 1-3 y cripto), 🚀 Lanzar ahora, ⏯️ Pausar/Reanudar, 🚫 Cancelar y reembolsar, 📊 Estado y 🎁 Reclamos.
- **Ciclo automático**: 2 ventanas diarias (`RUMBLE_WINDOWS`), hora aleatoria en cada una y aviso previo. `nextSpawnAt`, `windowIndex`, `activeRunId` y `paused` viven en MongoDB (`RumbleState`): un reinicio no pierde ni duplica partidas; el plan y el cursor de la partida también (continúa donde se quedó).
- **Entrada atómica** en Coinks (sin dobles cobros), pozo acumulativo, reembolso automático si se cancela o no se llega al mínimo.
- **Equipo y boosts**: se leen al empezar (armas/armadura/casco y cargas de boosts), consumen 1 carga / 1 uso (el Remache salva uno) y suman fuerza con TOPE (`RUMBLE_MAX_BONUS`): quien no tiene ítems también puede ganar. Modificadores rotativos (Lodazal, Armería, Jamón Blindado, Tormenta, Fiebre de Trufas, Cerdo de Oro).
- **Ganador** con `crypto.randomInt` ponderado (auditable en `RumbleRun.draw`), multiplicador 1x–10x con pesos configurables y tope opcional. El premio se acredita como `rumble_win` (cuenta para el leaderboard mensual).
- **Premios NFT/cripto**: se guardan como reclamos (`SpecialLootboxClaim`, `source: 'rumble'`) con el mismo botón **Reclamar** + wallet y confirmación en el panel.
- Despliegue: `npm run deploy` (comando nuevo) y variables `RUMBLE_*` de `.env.example`.

## Novedades v7.26 — 📋 Plantillas y panel de Lootbox Especial más estable
- **Plantillas** (MongoDB, máx. 20 por servidor): nombre, bolsa, curva Top 5, precio, máx. tickets, duración, avisos 1h/30m, canal/rol, imagen y premios NFT/cripto. Botón **📋 Plantillas** → lanzar (crea y abre en 1 clic) o eliminar; **💾 Plantilla** en el gestor guarda la caja actual (mismo nombre = actualiza).
- **Crear** = 1 modal con valores de `SLB_DEFAULT_DURATION/FEE/MAX_TICKETS`; premios e imagen son un paso opcional (**🏆 Premios e imagen**). Abrir, Cerrar y sortear y Cancelar actúan directo, sin pantallas de confirmación.
- **Estabilidad**: cada handler responde (defer/showModal) antes de tocar la BD, lecturas previas a modales con límite de ~2 s, try/catch con error visible, sin collectors y customId por ID (`slp:<acción>:<idCaja>`), válidos tras reiniciar.

## Novedades v7.15 — 🕹️ Panel Arcade (Piggy Crash, Buscaminas, Ranking)

- **`/arcade`** genera un enlace personal **firmado (HMAC-SHA256), de un solo uso y válido 1 hora**; solo lo ve quien ejecuta el comando. Al abrirlo, el servidor lo canjea por una cookie de sesión firmada (HttpOnly, SameSite=Lax, 3 h) y redirige a `/arcade/`. El ID de Discord sale **solo de la firma**: cambiar la URL, el cuerpo o la cookie lo invalida. Las POST exigen la cabecera `X-Arcade` y un `Origin` propio (anti-CSRF) y hay límite de peticiones.
- **Todo en el servidor:** apuesta (`removeCoinks` atómico, una partida abierta por usuario con índice único parcial), punto de explosión, posición de bombas, multiplicadores y premios (`addCoinks` solo a quien consigue cambiar el estado de la partida con un `findOneAndUpdate` condicionado; un cobro doble paga una vez). El cliente nunca recibe el punto de explosión ni las bombas hasta que la partida termina. `reconcile()` (cada 5 min) abona premios pendientes y reembolsa apuestas cobradas cuya partida quedó a medias.
- **Matemática** (`web/arcade/math.js`): Crash con RTP 96 % en cualquier momento de retirada (simulado: 95.9–96.3 %), 4 % de explosión instantánea, máx. 100x; Buscaminas 5×5 con 1–24 bombas, RTP 96 %. Límites configurables con variables `ARCADE_*` (ver `.env.example`): apuesta 10–5,000 y premio máx. 50,000 por partida. El Arcade **no** cuenta para el ranking mensual del bot.
- **Web** (`public/arcade/`): barra fija con usuario y saldo (se actualiza cada 3 s y tras cada acción), pestañas Crash / Buscaminas / Ranking (mejor multiplicador o mayor ganancia, este mes o histórico).
- **Tus sprites:** pon los PNG en `public/arcade/sprites/` (`piggy-fly.png`, `win.png`, `lose.png`, `tile-closed.png`, `tile-coin.png`, `tile-bomb.png`, opcional `crash-bg.png`). Sin archivo = emoji/color de respaldo. Animaciones como tira horizontal declarada en `sprites.json`. Detalles en `public/arcade/sprites/README.md`.
- Archivos nuevos: `commands/games/arcade.js`, `routes/arcade.js`, `web/arcade/{math,auth,service}.js`, `models/ArcadeGame.js`, `public/arcade/*`. Cambios menores: `web/server.js` (montaje), `utils/economy.js` (el Arcade no suma al ranking mensual), locales. **Requiere `npm run deploy`** (comando nuevo).

## Novedades v7.14 — leaderboard mensual y tienda rotativa premium

- **Leaderboard por Coinks ganados en el mes:** campo nuevo `User.monthlyCoinks` (opcional, por defecto 0; los usuarios existentes no necesitan migración). Suma lo ganado en expediciones y premios de cajas, sorteos y juegos; **no cuentan** reembolsos, regalos de admin, transferencias, airdrops ni ventas de objetos. El día 1 (tras cerrar la temporada y dar los roles) solo `monthlyCoinks` vuelve a 0: **`coinks`, equipo, inventario y NFTs no se tocan nunca**. Al arrancar por primera vez se rellena el mes en curso desde expediciones y el libro contable (migración `002-monthly.js`, una sola vez).
- **Tienda rotativa solo épicos y legendarios:** 3 épicos nuevos cada 12 h y 2 legendarios cada 24 h, **1 unidad por objeto** y 1 por persona. Las rotaciones antiguas con objetos comunes/poco comunes/raros se retiran solas al arrancar (se borran sus tarjetas y se publica la nueva). Los objetos ya comprados siguen en los inventarios.
- Colección nueva `botmetas` (clave `lbMonth`: mes del contador). Sin índices nuevos.

## Novedades v7.13 — 🕹️ Web interactiva de Piggies (módulo independiente)

- **`/play/<id>`** (`routes/webview.js`): lee `public/piggies/metadata/<id>.json` y devuelve una página ligera con `<canvas>`: animación IDLE (frames 1–4), caminar con **WASD / flechas** (frames 5–12, botones táctiles en móvil) y botón **Comer** (frames 13–16; también tecla E). Hoja de 4×4 frames de 91×100 (`public/piggies/sprite-config.json`).
- **Assets estáticos** en `public/piggies/` → `metadata/` y `sprites/` (se sirven en `/piggies/metadata/150.json` y `/piggies/sprites/150.png`). Detalles de la hoja de sprites, `sprite-config.json` y uso de Volume en `public/piggies/README.md`.
- **`/p <id>`** (`commands/games/p.js`): embed con nombre, descripción, atributos y vista previa + botón de enlace «🕹️ Jugar con Piggie #150». **Requiere `npm run deploy`** (comando nuevo).
- **Independiente:** no usa MongoDB ni toca expediciones, tienda ni inventario. Lo único añadido al bot es un bloque `try/catch` en `index.js` que arranca el servidor (`web/server.js`); si falla, el bot sigue igual.
- **Configuración (Railway):** genera un dominio en *Settings → Networking*; el bot usa `PORT` y `RAILWAY_PUBLIC_DOMAIN` solos. Con dominio propio define `PUBLIC_URL`. Opcionales: `WEB_ENABLED=off`, `PIGGIES_DIR`.
- Dependencia nueva: `express` (ejecuta `npm install`; Railway lo hace al desplegar).

## Novedades v7.12 — 💎 Caja Mítica

- Nueva caja de **20,000 Coinks** (10× la Legendaria) que entrega un **set completo**: arma + armadura + casco de equipo exclusivo **épico o legendario con usos** (los mismos objetos y usos que la tienda: 4). Cada pieza es legendaria con 30 %; si ninguna lo es, una se mejora (mínimo 1 🟡 asegurada). Media: 1.24 legendarias + 1.76 épicas.
- **Balance** (cálculo con el modelo de `npm run expedition:ev`): al precio de la tienda el contenido vale ≈ 15,900; usado entero en el Trono (4 expediciones) rinde ≈ 19,600, así que a 20,000 es break-even en el mejor caso y un gasto neto en cualquier otra zona (Abismo ≈ 11,300). No crea ventaja nueva: es el equipo de siempre, sin el límite de stock de la tienda. Los usos finitos impiden acumular ventaja con dinero.
- Aparece como 4.º botón del panel: vuelve a ejecutar `/lootbox-admin panel` para actualizar el mensaje. No hace falta `npm run deploy`. Se anuncia en el canal de logs como premio épico.

## Novedades v7.11 — equipo rentable y techo de éxito en zonas bajas

- **Techo de éxito por zona** (`zone.maxSurvival` en `data/gameData.js`): Bosque **85%**, Cueva **82%**, Volcán **80%**. Cuenta equipo + evento + perk de *revivir* (éste se recorta para no pasar del techo). Ruinas/Abismo/Trono siguen con el global 95%.
- **Precios y durabilidad de la tienda** (`data/exclusive.js`): común 650 (2 usos), poco común 1,650 (3), raro 3,300 (4), épico 4,600 (**4**, antes 5), legendario 6,300 (4, antes 11,000).
- **Calibración:** un set completo de tienda deja entre **+20% y +25% neto** sobre su coste por expedición en el **Trono**; en zonas más bajas sale negativo (se compra por seguridad, no por beneficio). Compruébalo con `npm run expedition:ev` (tabla "Rentabilidad").
- Las rotaciones de tienda ya abiertas conservan el precio anterior hasta que roten. Al arrancar, la migración recorta los usos de objetos ya comprados al nuevo máximo.

## Novedades v7.10 — rebalanceo de la economía

Zonas, fórmula aditiva con techo de 35,000, eventos máx. +50%, equipo con menos usos y bonus, y robo del jefe en zonas altas: ver la sección *Zonas y recompensas*. No hace falta `npm run deploy`.

## Novedades v7.9

1. **`/inventario` único:** sin subcomandos. Muestra directamente el panel con equipar, desequipar, vender y fusionar (botones y menús). Se eliminaron `equipar`, `desequipar`, `vender`, `fusionar` y `recetas`.
2. **Lootbox:** solo queda `/lootbox-admin` (`panel`, `nft-agregar`, `nft-listar`, `nft-quitar`, `nft-pendientes`, `nft-entregar`); las cajas se abren desde el panel.
3. **Leaderboard con 4 roles:** Top 1, Top 2, Top 3 y Top 4–10 (ver arriba). Un rol por puesto, sin repetir.
4. **Embed del leaderboard:** sin `#1/#2…`, nombre en **negrita** antes del título y una línea en blanco entre jugadores. Nuevo comando público `/ballenas-chiquero` (EN `/pigsty-whales`) para ver la tabla en cualquier canal.
⚠️ Ejecuta `npm run deploy` (cambiaron comandos).

## Novedades v7.8 — correcciones y rediseño

- **Arranque:** los archivos viejos `commands/games/lootbox.js` y `commands/economy/tienda.js` ahora se **ignoran con un aviso** en vez de tumbar el bot con "Componente duplicado". Aun así, lo ideal es borrarlos (o reemplazar la carpeta completa conservando solo tu `.env`).
- **Tienda de expedición (E11000):** la causa era que al limpiar el panel se re-guardaban las rotaciones antiguas (sin `tier`) y Mongoose les ponía `tier: 'fast'`, chocando con la rotación nueva del mismo slot. Ahora (1) se limpian con `updateOne`, (2) la migración marca las antiguas como `legacy`, elimina duplicados y corrige un índice no único, y (3) la creación de rotaciones es un `upsert` atómico. Todo se aplica solo al arrancar; no hace falta borrar índices a mano.
- **Leaderboard:** cada puesto en 3 líneas exactas: `🥇 #1 @Usuario — Título` / `🏛️ Coinks: 91,166 • 🗺️ Expeditions: 13` / `🍀 Luck: 43% (Balanced) • 🔥 Streak: 4 days (Steady)`.
- **Inventario:** esferas de rareza (🟡 Legendario, 🟣 Épico, 🔵 Raro, 🟢 Poco común, ⚪ Común; el legendario pasó de 🟠 a 🟡 en todo el bot), bonus en negrita, usos como `7/9 usos`, copias idénticas agrupadas con `x2`, y una línea de aire entre categorías.

## Novedades v7.7 — Suerte y constancia en el leaderboard

Cada puesto del Top 10 ahora se ve así:

```
🥇 #1 @Usuario — Ballena Suprema 🐋
💰 Coinks: 45,200 | 🗺️ Expediciones: 128
🍀 Suerte: 78% (Buena estrella) | 🔥 Constancia: 12 días (Imparable)
```

- **🍀/📉 Suerte (1–99 %):** intento = apertura de caja o expedición completada; acierto = premio Épico/Legendario (o NFT). Se compara la tasa del jugador con la **media de todo el servidor** (50 % = igual que el promedio; el triple = 75 %; la mitad = 33 %), suavizada para que 1 acierto en 1 intento no dé 99 %. Con menos de 5 intentos sale "sin datos (novato)". Etiquetas: Bendecido ≥85, Buena estrella ≥65, Equilibrado ≥40, Mala racha ≥20, Pura mula <20.
- **🔥 Constancia:** días seguidos con alguna expedición enviada o caja abierta (día según `LEADERBOARD_TIMEZONE`; la racha sigue viva si hoy aún no jugaste pero ayer sí). Etiquetas: Dormido 0, Calentando 1-2, Constante 3-6, Imparable 7-13, Leyenda 14+.
- El botón **🐷 Mi puesto** también muestra tu suerte y tu constancia.
- No hace falta migrar nada ni ejecutar `npm run deploy`: se calcula con los historiales que ya guarda el bot. Exclusiones, roles mensuales y anuncio de temporada no cambian.

## Novedades v7.6 — Liga de Ballenas del Chiquero (leaderboard)

- **Panel:** `/leaderboard-admin panel canal:#ranking` publica un embed con el **Top 10** (🥇🥈🥉…, mención, Coinks y expediciones completadas). Se actualiza solo cada 10 min (`LEADERBOARD_REFRESH_MIN`) y tiene botones **🔄 Actualizar** y **🐷 Mi puesto** (privado). Orden: Coinks, y a igualdad, más expediciones. Solo salen miembros que siguen en el servidor y no son bots.
- **Exclusiones:** `/leaderboard-admin excluir @usuario`, `incluir @usuario` y `excluidos`. También puedes fijar una lista negra fija en el `.env`: `LEADERBOARD_BLACKLIST_IDS=id1,id2`.
- **Roles por puesto (v7.9):** `/leaderboard-admin rol top1:@… top2:@… top3:@… top10:@…` (Top 10 = puestos #4–#10). Se reparten solos al refrescar el panel y al cerrar la temporada, y se quitan a quien cambia de rango. `LEADERBOARD_LIVE_ROLES=off` los deja solo para el cierre mensual.
- **Temporada mensual:** el día 1 de cada mes a las 00:05 (zona `LEADERBOARD_TIMEZONE`, por defecto `CRON_TIMEZONE` o UTC; para Ecuador `America/Guayaquil`) el bot da el rol a los 3 primeros, se lo quita a quien bajó y anuncia a los ganadores en el canal de eventos (si no hay, en el del panel). Si el bot estaba apagado ese día, recupera el cierre al arrancar. `temporada-ahora` lo ejecuta manualmente (para probar).
- Los Coinks **no se reinician**: la tabla es acumulada y lo que cambia cada mes es quién lleva el rol.
- El rol del bot debe estar **por encima** del rol Top 3 y tener *Gestionar roles*. Nuevo comando → ejecuta `npm run deploy`.

## Novedades v7.5

1. **Inventario por categorías** (`/inventario`): 🛡️ CASCO / ⚔️ ARMA / 🥋 ARMADURA, cada una ordenada de Legendario a Común, con `[Rareza] Nombre (Tienda Expedición) (+X%) - N usos`.
2. **Panel de cajas interactivo:** `/lootbox-admin panel canal:#cajas imagen:https://…` publica un embed con imagen configurable y 3 botones (Caja 100 / 500 / 2000 Coinks) con resumen de premios y probabilidades. `quitar-imagen:true` vuelve a la imagen por defecto (`data/media.json`, clave `lootbox.panel`) y `desactivar:true` borra el panel. Los resultados son privados por defecto (`LOOTBOX_PUBLIC=on` para hacerlos públicos). El comando `/lootbox` **fue eliminado**.
3. **Tienda de expedición:** común/poco común/raro rotan cada 12 h; épico/legendario cada 24 h (`EXPSHOP_SLOW_ROTATION_HOURS`). Ambas frecuencias son independientes y el panel solo se republica cuando algo rota. La migración elimina sola el índice antiguo.

⚠️ Ejecuta `npm run deploy` (cambiaron comandos).

## Novedades de la v7.4: el bot llena solo el índice de Token IDs

Ya no tienes que cargar nada a mano. `tasks/tokenOwnersTask.js` mantiene el índice de los grupos 1/1 en segundo plano:
- **Primera carga:** 1 minuto después de arrancar, si faltan tokens en el índice.
- **Refresco diario:** a las 02:30 (`TOKEN_OWNERS_CRON`, zona `CRON_TIMEZONE`), una hora antes de la sincronización de roles de las 03:00. Solo relee los tokens que faltan o tienen más de ~20 h.
- **Muy despacio y aparte:** una lectura cada 0,4 s (`TOKEN_OWNERS_DELAY_MS`), una a la vez, con reintentos. Un fallo conserva el dato anterior; tras 10 fallos seguidos se corta y reintenta en el siguiente ciclo. Un token quemado/inexistente queda sin dueño.
- **Si algo cambió** (primera carga o un 1/1 cambió de dueño), el bot sincroniza los roles de ese servidor automáticamente.
- **La sincronización de roles sigue leyendo SOLO MongoDB**; la blockchain solo se toca en este refresco aislado (~108 lecturas al día con tus 3 grupos, no por usuario).
- `TOKEN_OWNERS_AUTO=off` lo desactiva (entonces usa `tokens-importar` / `tokens-actualizar`, que siguen funcionando). Los logs de Railway muestran `[nft] Índice de Token IDs: …`.

**Antes de arrancar:** pon los `role_id` reales en `data/token-roles.json` (o `TOKEN_ROLES_JSON`), registra las colecciones con `/nft-registrar coleccion` con el mismo nombre que usa el campo `coleccion` del JSON, y usa un RPC propio en `RPC_EVM_URL`/`RPC_RONIN_URL`.

---

# Novedades de la v7.3

## Novedades de la v7.3: índice interno de Token IDs (sin blockchain)

Los logs mostraban `400 Bad Request` / `missing response for request` hasta en la lectura normal de las colecciones: el **RPC público** que trae por defecto el bot (`RPC_EVM_URL`/`RPC_RONIN_URL`) limita las peticiones. Para que los grupos 1/1 no dependan de él, ahora **no consultan la cadena**: usan un índice propio guardado en MongoDB.

**Cómo llenar el índice** (dos formas; la primera no toca la blockchain):
1. **`/nft-registrar tokens-importar coleccion:Piggies archivo:<csv/json>`** — adjunta un archivo con los dueños actuales. CSV: una línea por token, `token_id,wallet` (con o sin cabecera; admite `,` `;` o tabulador). JSON: `{"3": "0x…", "853": "0x…"}` o `[{"token_id":3,"owner":"0x…"}]`. Puedes exportarlo del explorador/marketplace de tu colección (lista de holders con token ID) o de cualquier indexador. Filas con wallet inválida se ignoran y se te avisa; una wallet vacía/`null` significa «quemado/sin dueño». Máx. 2 MB. Se pueden importar solo los IDs de tus grupos o toda la colección.
2. **`/nft-registrar tokens-actualizar coleccion:Piggies`** — lee de la cadena **solo los IDs de tus grupos**, de uno en uno, con pausa de 0,4 s y reintentos; un fallo conserva el dato anterior y se corta tras 10 fallos seguidos. Es una acción manual del admin, **nunca** parte de la sincronización.

**Mantenerlo al día:** el índice es una foto; si los 1/1 cambian de dueño, vuelve a importar o ejecuta `tokens-actualizar` (puedes hacerlo cuando quieras; no corre solo). Después, `/nft-registrar sincronizar`. `/nft-registrar token-roles` muestra por grupo cuántos tokens tiene el índice y cuándo se actualizó por última vez.

**Recomendación:** pon un RPC propio (Alchemy, Infura, Chainstack, QuickNode…) en `RPC_EVM_URL` / `RPC_RONIN_URL` de Railway. Aun con el índice, la lectura base de las colecciones (rol de Holder) sigue usando el RPC; las lecturas tienen reintentos con espera creciente y `NFT_RPC_CONCURRENCY` (por defecto 3) limita la simultaneidad.

---

# Novedades de la v7.2.1

> **v7.2.1:** corrige los errores `400 Bad Request` / `missing response for request` de los grupos 1/1: ya no se consulta la cadena por cada Token ID del JSON (eran ~108 `ownerOf` por sincronización). Ahora los IDs vienen de la lectura normal de la wallet y se comparan en local; además todas las lecturas RPC **reintentan con espera creciente** (0,5 s · 1 s · 2 s) y la concurrencia bajó a 3 (`NFT_RPC_CONCURRENCY`).

## Novedades de la v7.2: roles por Token ID (1/1) con JSON externo

Da roles a quien tenga **tokens concretos** (por ID), con la lista y el `role_id` en un JSON que puedes cambiar sin tocar el código.

**Dónde vive el JSON** (el primero que exista): la variable de entorno `TOKEN_ROLES_JSON` (cómoda en Railway: editas la variable y reinicias) o el archivo `data/token-roles.json` (`TOKEN_ROLES_FILE` cambia la ruta; se relee solo si el archivo cambia).

```json
{ "roles": [
  { "nombre_referencia": "Piggies OG 1/1", "descripcion": "…", "coleccion": "Piggies",
    "role_id": "123456789012345678", "token_ids": [3, 853, 996] }
] }
```

- **`coleccion` (nuevo campo, obligatorio):** nombre o contrato de una colección ya registrada con `/nft-registrar coleccion`. Hace falta porque los mismos IDs existen en colecciones distintas (en tu lista, el 996 y el 999 están en Piggies y en Baby Piggies). Si solo hay una colección activa, puede omitirse.
- **`role_id`:** mientras valga `TU_DISCORD_ROLE_ID_AQUI` (o no sea un ID válido) ese grupo se ignora y `/nft-registrar token-roles` te lo avisa. Cambiarlo es editar el JSON y reiniciar.
- **Cómo verifica (v7.3): índice interno, CERO llamadas a la blockchain.** Los roles por Token ID leen **solo MongoDB** (colección `TokenOwner`: token → wallet dueña) y comparan en local con las listas `token_ids` y con las wallets vinculadas del usuario. No hay `ownerOf`, ni `balanceOf`, ni metadatos para estos grupos. Si un grupo aún no tiene datos en el índice, su rol **no se quita** (y `/nft-registrar token-roles` lo muestra).
- **Se suma, no reemplaza:** convive con el rol de Holder, los roles por rasgo y por categoría. Un rol se quita solo cuando ya no corresponde **y** la lectura no falló (si el RPC se cae, nadie pierde roles). Un token quemado o inexistente se trata como «sin dueño».
- **Cuándo se aplica:** en la sincronización automática de 24 h, al vincular una wallet, y al instante con `/nft-registrar sincronizar`.
- **`/nft-registrar token-roles`** muestra cada grupo con su colección, nº de tokens y rol (✅ listo, ⚠️ falta colección o rol, ❌ el rol del bot está por debajo del rol a asignar).
- Los ids repetidos dentro de un grupo se ignoran; los roles deben estar **por debajo** del rol del bot.

**Pasos:** 1) registra las colecciones si no lo hiciste (`/nft-registrar coleccion`); 2) crea los 3 roles y copia sus IDs (modo desarrollador de Discord → clic derecho → Copiar ID); 3) edita `data/token-roles.json` (o `TOKEN_ROLES_JSON`) con el `role_id` y el nombre de la colección de cada grupo; 4) reinicia, revisa `/nft-registrar token-roles` y ejecuta `/nft-registrar sincronizar`. Por esto no hace falta `npm run deploy` salvo que sea tu primera vez con la v7.2 (hay un subcomando nuevo).

---

# Novedades de la v7.1

## Novedades de la v7.1

| # | Cambio | Dónde |
|---|--------|-------|
| 1 | **Desequipar**: en `/inventario`, menús para **equipar** y **desequipar** sin escribir nada. El objeto vuelve a la mochila **con sus usos restantes** | `commands/games/inventario.js`, `services/inventory.js` (`equipItem`, `unequip`) |
| 2 | **Inglés por defecto** (comandos, descripciones, mensajes y embeds) conservando el español para quien lo use | `config.js`, `utils/i18n.js`, `locales/commandText.js`, `utils/commandLocalization.js`, `deploy-commands.js` |
| 3 | **Roles por categoría de rasgos**: `/nft-registrar rasgo` sin `valor` da el rol a cualquier NFT que tenga ese tipo de rasgo | `commands/nft/nft-registrar.js`, `services/nftSync.js`, `utils/blockchain.js` |

### 1. Equipar y desequipar
- `/inventario` muestra la mochila con tres controles: botones *Vender*/*Fusionar*, menú **Equipar desde la mochila…** (lo mejor primero, hasta 25 modelos) y menú **Quitar equipo…** (solo las ranuras ocupadas, más *Quitar todo*). Al elegir, el mismo mensaje se redibuja.
- Quitar es **una sola operación atómica por ranura** (sale de la ranura y entra a la mochila a la vez): nunca se pierde ni se duplica un objeto. Mientras el cerdito está de expedición el equipo está **bloqueado** (igual que antes; si te olvidaste algo, `/expedicion cancelar`).
- Nota: en la v7 `equipar` vive en `/inventario` (ya no en `/expedicion`).

### 2. Idioma
- Prioridad: `/idioma` del usuario → idioma del cliente de Discord → idioma preferido del servidor → **`DEFAULT_LANG` (ahora `en`)**. Quien tenga Discord en español, o elija `/idioma español`, sigue viendo todo en español. Si falta una clave en un idioma, se usa el inglés.
- **Railway / `.env`:** si ya tenías la variable `DEFAULT_LANG=es`, cámbiala a `en` (o bórrala); si no, seguirá en español.
- **Comandos en Discord:** al hacer `npm run deploy`, la descripción base de cada comando es la inglesa y los usuarios con Discord en español ven la original; los **nombres** se ven en inglés con Discord en inglés (`/inventory`, `/expedition`, `/shop-admin`, `/nft-register`…). Internamente los nombres base no cambian (Discord siempre los envía igual), así que nada se rompe. Los usuarios con otros idiomas ven los nombres base (en español) con descripción en inglés.
- Los textos de los comandos están en `locales/commandText.js`. Al crear un comando nuevo, añade ahí su descripción en inglés; `npm run check:commands` (y el propio `deploy`) avisan de lo que falte.
- Los mensajes fijos del bot que mencionan comandos (p. ej. «usa `/expedicion cancelar`») usan el nombre base.

### 3. Roles por categoría de rasgos
`/nft-registrar rasgo coleccion:<nombre> tipo:<categoría> rol:@rol [valor:<valor>]`
- **Con `valor`** (p. ej. `tipo:Background valor:Gold`): regla exacta, como antes.
- **Sin `valor`** (p. ej. `tipo:Special rol:@Piggy 1/1`): **categoría**: cualquier NFT que tenga un rasgo `Special`, con el valor que sea, da el rol. Se ignoran los valores vacíos tipo `none`, `n/a`, `no`, `ninguno`, `-`.
- Si tus metadatos son `Category = special`, usa `tipo:Category valor:special` (regla exacta).
- **No toca el rol de Holder** ni la verificación de balance: los roles de rasgo se suman a los de holder (se calcula la unión de todas las colecciones y wallets vinculadas) y, como siempre, un rol se quita solo si ya no corresponde y la lectura de esa colección no falló. Repetir el comando con el mismo `tipo` y `valor` solo cambia el rol. `/nft-registrar listar` muestra las categorías como `Special = (cualquier valor)`. Requiere contratos ERC721Enumerable (como los roles por rasgo).
- Tras configurarlo ejecuta `/nft-registrar sincronizar` (si no, se aplica en la sincronización de 24 h).

### Actualizar desde la v7
1. Copia **todo** el código reemplazando (conserva `.env`). No hacen falta paquetes nuevos.
2. En Railway, pon `DEFAULT_LANG=en` (o bórrala).
3. **`npm run deploy`** (registra los nombres/descripciones localizados y el nuevo `/inventario desequipar`) y reinicia.

---

> Lo que sigue es la documentación de la v7, que sigue vigente.

# 🪙 Coinks Bot v7

**v7 = tu versión estable v4 + únicamente los 7 cambios pedidos.** Sin `canvas`, sin paperdoll y sin `interactions/`: todo el equipo se muestra con emojis y texto. Los botones persistentes viven **dentro del archivo del comando** que los crea, y si alguna vez hay un componente duplicado el bot te dice exactamente qué dos archivos lo declaran.

## Qué cambió respecto a la v4

| # | Cambio | Dónde |
|---|--------|-------|
| 1 | Comandos de configuración solo para admins (**Gestionar servidor**): canal de la tienda de expedición, republicar, etc. | `utils/permissions.js`, `/set-expedition-shop-channel` |
| 2 | **Eventos programados** (inicio y fin automáticos) y **rol a mencionar** al empezar y terminar | `/evento-admin programar`, `/set-ping-role tipo:eventos` |
| 3 | **Arte por zona** en `media.json` (`expedition.start.<zona>`, `expedition.survive.<zona>`, `expedition.die.<zona>`; `expedicion.*` es alias) | `utils/media.js`, `data/media.json` |
| 4 | **Un solo `/inventario`**: ver, equipar, vender, fusionar, recetas | `commands/games/inventario.js`, `services/inventory.js` |
| 5 | **Canal de log de compras** (tienda, NFT y Tienda de Expedición; las destacadas resaltan) | `/set-purchases-channel`, `services/purchaseLog.js` |
| 6 | **Auto-roles por botones** (eventos, drops, novedades) sin `@everyone` | `/autoroles`, `/set-ping-role` |
| 7 | **Limpieza:** retirados `/evento`, `/tienda` (ver/comprar/compras), `/tienda-expedicion` y los subcomandos de inventario dentro de `/expedicion` | ver tabla de abajo |

**Fuera de esta versión (a propósito):** la animación de apertura de cajas estilo Counter-Strike. Quedó fuera porque pediste "únicamente" estos puntos; las cajas son las de la v4 (ahora con panel, ver v7.5). Se puede añadir después como cambio aparte.

## Actualizar desde la v4 (importante)

1. Copia de seguridad (código y base de datos).
2. **Borra la carpeta vieja del bot y copia esta COMPLETA**, conservando solo tu `.env`. No mezcles archivos: un `tienda.js` o `interactions/` viejo junto a los nuevos es la causa típica del error *Componente duplicado*.
3. `npm install` → **`npm run deploy`** (reemplaza la lista completa y Discord borra los comandos retirados) → `npm start`.
4. No hay migración: los campos nuevos (`eventsRoleId`, `dropsRoleId`, `shopRoleId`, `purchasesChannelId`, tipo NFT de artículo, `RolePanel`, estados de evento `scheduled`/`cancelled`) se crean solos y los datos de la v4 siguen válidos.
5. Configura lo que quieras: `/set-expedition-shop-channel`, `/set-purchases-channel`, `/autoroles`, `/set-ping-role`.

## Comandos

- **Jugadores:** `/coinks-saldo`, `/coinks-transferir`, `/juego-colores`, `/expedicion` (enviar, estado, cancelar), `/inventario` (panel único con botones y menús), `/ballenas-chiquero` (EN `/pigsty-whales`), `/idioma` (las cajas se abren con los botones del panel).
- **Admins** (Gestionar servidor): `/set-store-channel`, `/set-expedition-shop-channel`, `/set-events-channel`, `/set-logs-channel`, `/set-purchases-channel`, `/set-ping-role`, `/autoroles`, `/evento-admin`, `/tienda-admin`, `/lootbox-admin`, `/lootbox-panel`, `/coinks-dar`, `/coinks-airdrop`, `/nft-registrar`, `/verificacion-panel`, `/wallet-desvincular`.
- **Solo dueño/Administrador:** `/set-admin-role`.

| Retirado | Dónde queda la función |
|---|---|
| `/evento` | Avisos en el canal de eventos (con mención al rol). Gestión en `/evento-admin` |
| `/tienda ver/comprar/compras` | Botón *Comprar* de cada tarjeta del canal de `/set-store-channel`; historial en el log de compras |
| `/tienda-expedicion` | Botón del panel de `/set-expedition-shop-channel` |
| `/expedicion equipar/inventario/recetas` | `/inventario equipar/ver/recetas`. Si Discord aún muestra uno viejo, el bot responde que se movió (se limpia con `npm run deploy`) |

## 1. Permisos: "Gestionar servidor"

Pueden administrar: el dueño, quien tenga *Administrador*, quien tenga **Gestionar servidor** y los roles autorizados con `/set-admin-role` (solo dueño/Administrador puede autorizar roles). Los comandos se registran con permiso por defecto *Gestionar servidor* (Discord los oculta al resto) y el bot lo vuelve a comprobar al ejecutar: comandos, autocompletados y botones, de forma centralizada en `events/interactionCreate.js`. Para exigir solo *Administrador*, cambia `ManageGuild` por `Administrator` en `utils/permissions.js` y en los `setDefaultMemberPermissions`. Los botones de usuario (comprar, entrar a la Lootbox Especial, wallets, auto-roles, inventario) son públicos a propósito. Discord no deja que un bot cambie la visibilidad de sus comandos: para que un rol de `/set-admin-role` los *vea*, permítelos una vez en *Ajustes → Integraciones → tu bot*.

**Tienda de expedición:** `/set-expedition-shop-channel canal:#tienda` la publica y la mantiene sola (rota cada 12 h, stock en vivo). `republicar:true` la vuelve a publicar en el canal ya configurado; `desactivar:true` la quita.

## 2. Eventos programados y rol a mencionar

- `/evento-admin programar tipo:Tormenta de Sangre en:3h` (o `fecha:2026-10-12 18:30` en **UTC**; `horas:` fija la duración, si no se usa la del evento; máx. 90 días). Empieza y termina solo, con anuncio y mención, y sobrevive a reinicios. Se rechazan horarios que choquen con otro evento activo o programado.
- `/evento-admin programados` lista, `cancelar-programado` anula, `iniciar` lanza uno ya, `terminar` cierra el activo.
- `/set-ping-role tipo:eventos rol:@Eventos` → se menciona a ese rol al **empezar** y al **terminar** (sin `rol`: muestra el actual; `quitar:true`: lo borra). El rol debe ser *mencionable* o el bot necesita *Mencionar @everyone, @here y todos los roles* en el canal de eventos (el comando avisa si falta). `@everyone` (opción de `/set-events-channel`) sigue siendo opcional y solo al empezar.
- Mientras haya un evento activo o programado, el generador automático espera; los eventos sorpresa siguen apareciendo solos cuando no hay nada programado.

## 3. Arte por zona en `media.json`

Orden de búsqueda (de más específica a más general):

- **Inicio:** `expedition.start.<zona>` → `expedition.start`
- **Supervivencia:** `expedition.survive.<zona>.<rareza>` → `expedition.survive.<zona>` → `expedition.survive.<rareza>` → `expedition.survive`
- **Muerte:** `expedition.die.<zona>` → `expedition.die`

Zonas: `bosque`, `cueva`, `volcan`, `ruinas`, `abismo`, `trono`. Rarezas: `common` … `legendary`. El prefijo **`expedicion.`** es alias de `expedition.` (`expedicion.start.bosque` = `expedition.start.bosque`). El fichero ya trae las claves por zona vacías (sin imagen = sin imagen). Más: `event.end.<evento>`. Formato de `media.json` más abajo.

## 4. `/inventario` único

| Subcomando | Qué hace |
|---|---|
| `ver` | Equipo, perks, mochila (los exclusivos con sus usos), estadísticas y botones **Vender** / **Fusionar** |
| `equipar` | Equipa un objeto (bloqueado mientras el cerdito está de expedición) |
| `desequipar [ranura]` | Devuelve el equipo a la mochila con sus usos restantes (v7.1) |
| `vender objeto cantidad|todos` | Venta con confirmación; los exclusivos no se venden |
| `fusionar` | Categoría → objetos → confirmación (tarifa y % de éxito visibles) |
| `recetas` | Precios de venta y recetas de fusión |

Todo es atómico sobre saldo e inventario (`services/inventory.js`); comandos y botones llaman a las mismas funciones. Los objetos se muestran con emoji de rareza + nombre + bonus (p. ej. `🔵 Hacha Pezuña (+10%)`).

## 5. Log de compras

`/set-purchases-channel canal:#compras [publico:true] [desactivar:true]`. Cada compra publica comprador, precio, stock restante, entrega y, en la Tienda de Expedición, rareza, bonus, usos y perks. Salen con 🌟 las de **NFT**, las de **5000 Coinks o más** (`PURCHASE_HIGHLIGHT_MIN`) y los objetos épicos/legendarios.

- **NFT en la tienda:** `/tienda-admin agregar tipo:NFT` (`contrato`, `token-id` y `red` son informativos). El comprador **necesita wallet vinculada**; el pedido queda pendiente y el log muestra la(s) wallet(s). Al enviarlo: `/tienda-admin entregar pedido:… tx:<hash>`. El bot **nunca custodia NFT ni claves**.
- **Privacidad:** por defecto el log es para el staff (ID del comprador, wallets completas, ID de pedido). Con `publico:true`, wallets abreviadas y sin IDs.
- Sin canal configurado, los pedidos manuales/NFT siguen avisando al canal de admins del `.env`.

## 6. Auto-roles y roles de aviso

1. `/autoroles crear titulo:"Avisos" descripcion:"…" [canal] [color]` publica el panel.
2. `/autoroles agregar panel:Avisos nuevo-rol:"Avisos de eventos" emoji:🔔 ping:eventos` crea el rol (mencionable, **sin permisos**), añade su botón y lo registra como rol de aviso. También `rol:@existente`. `ping`: `eventos`, `lootbox`, `tienda`.
3. `/autoroles quitar|eliminar|listar` (hasta 25 botones por panel, 10 paneles por servidor). Cada clic activa/desactiva el rol (respuesta privada); los botones sobreviven a reinicios.

**Seguridad:** un auto-rol no puede dar permisos de moderación/administración, ni ser un rol gestionado por una integración, ni de admin del bot, ni estar por encima del rol del bot. Se comprueba al añadirlo **y en cada clic**. Un botón de un rol retirado deja de funcionar. Para `nuevo-rol` el bot necesita *Gestionar roles*.

`/set-ping-role tipo:(eventos|lootbox|tienda) rol:@rol`:
- **eventos** → al empezar y al terminar un evento.
- **lootbox** → en premios épicos/legendarios y NFT de alto valor del canal de premios, **en vez de `@everyone`** (máx. un aviso por minuto). Sin rol se usa `@everyone` solo si lo dejaste activo en `/set-logs-channel`.
- **tienda** → al publicar un artículo **nuevo** y cuando la Tienda de Expedición se renueva sola.

---

# Referencia general (heredada de la v4, sigue vigente)

## Eventos globales

- `/set-events-channel canal:#eventos [everyone:true]` los activa. El primero llega entre 2 y 24 h después; tras cada evento, el siguiente aparece pasadas entre **8 y 72 h** (`events.minGapHours/maxGapHours` en `config.js`) y dura 2-6 h según el tipo. Es totalmente automático y sobrevive a reinicios (todo está en MongoDB).
- Efectos (`data/events.js`): Tormenta de Sangre −15% supervivencia y Coinks ×1,5; Lluvia de Estrellas +10% y ×1,25; Fiebre del Oro Coinks ×2; Niebla Espectral −5% y ×1,15. Cada expedición exitosa tiene una probabilidad (15-25%) de soltar un **objeto único del evento** (rareza `event`, 3 por evento, perks de +Coinks o "sobrevivir a la muerte", 15 usos, no vendibles ni fusionables).
- Cada premio de evento se anuncia en el canal de eventos **mencionando al ganador**.

## Tienda de Expedición rotativa

- `/set-expedition-shop-channel canal:#tienda-expedicion` publica un **panel**: cabecera + una tarjeta por objeto (imagen opcional, stats, usos, precio, stock y botón *Comprar*). Cada **12 h** (`EXPSHOP_ROTATION_HOURS`, 2 rotaciones al día) el bot borra el panel anterior y publica un escaparate nuevo de **10 objetos** (2 comunes, 2 poco comunes, 3 raros, 2 épicos, 1 legendario; arma/armadura/casco al azar y sin repetir los de la rotación anterior). El stock se actualiza solo con cada compra.
- Catálogo: 30 objetos exclusivos (`data/exclusive.js`). **No caen** en expediciones, cajas, ni se pueden fusionar o vender. Stats: +6%…+32% de supervivencia según rareza (el doble que el equipo normal) y algunos con perks.
- **Usos limitados** por rareza: común 3, poco común 5, raro 7, épico 9, legendario 11 (los de evento, 15). Se gasta **1 uso por expedición completada** (las canceladas no gastan). Al llegar a 0 el objeto se rompe y se avisa en el resultado.
- Precio / stock por rotación y servidor: 300/8, 700/6, 1.800/4, 4.500/2 y 11.000/1 Coinks (`SHOP_PRICE`/`SHOP_STOCK`). **Máximo 1 unidad por persona y rotación** (para que un solo jugador no acapare). La compra es atómica (reserva de stock → cobro → entrega, con reversión si algo falla).
- Se compra con el botón de cada tarjeta del panel (no hay comando manual).
- Equipar: el equipo **se bloquea mientras el cerdito está de expedición** (así el equipo y los usos del resultado son los que salieron). Si olvidaste algo: cancela.
- Imágenes: `data/media.json` → `expshop.header`, `expshop.rarity.<rareza>` y `expshop.item.<id>` (por objeto).

## Cancelar una expedición

`/expedicion cancelar` (con confirmación). Coste = `12 × multiplicador de recompensa × (0,4 + 0,6 × fracción de tiempo transcurrido)`, mínimo 5: **cuanto antes canceles, menos pagas**. El cerdito vuelve sin botín y sin gastar usos; luego puedes equipar y reenviar. Si la expedición termina en ese instante, se te devuelve el cobro. Ajustable en `CANCEL` (`data/gameData.js`).

## Zonas y recompensas (rebalanceo v7.10)

Coinks de una expedición exitosa = rango de la rareza × `rewardMult` × (1 + bonus **sumados** de equipo y evento), recortado a **35,000** como máximo (`MAX_COINKS_PER_EXPEDITION` en `data/gameData.js`). La suerte de la zona solo cambia las probabilidades de rareza; no multiplica.

| Zona | Duración | Éxito base | Multiplicador | Eficacia equipo normal | Jefe |
|---|---|---|---|---|---|
| 🌲 Bosque Embarrado | 10 min | 75% | ×1,0 | 100% | — |
| 🕳️ Cueva Oscura | 30 min | 60% | ×2,5 | 100% | — |
| 🌋 Volcán Jamonero | 1 h | 45% | ×5,0 | 90% | — |
| 🏛️ Ruinas Malditas | 4 h | 35% | ×15,0 | 70% | sí |
| 🌀 Abismo Eterno | 12 h | 25% | ×35,0 | 50% | sí |
| 🐉 Trono del Dragón | 1 día | 15% | ×60,0 | 35% | sí |

- **Robo del jefe:** en las 3 zonas altas, si la expedición **fracasa** (tras intentar el perk de revivir) hay un 30% de emboscada: el jefe se lleva el 5% de los Coinks de tu cartera en ese momento, máximo 10,000 por derrota. En zonas bajas fracasar solo da 0. Se avisa al enviar y el resultado muestra un mensaje por zona. Constantes en `BOSS` (`data/gameData.js`).
- **Eventos:** ahora dan un bonus **aditivo** (`coinBonus`, máx. +50%): Tormenta de Sangre +50%, Lluvia de Estrellas +25%, Fiebre del Oro +50% (antes ×2), Niebla Espectral +15%.
- **Equipo exclusivo:** usos máximos común 2, poco común 3, raro 4, épico 5, legendario 4, de evento 5 (antes 3/5/7/9/11/15). Bonus de supervivencia: legendarios +15–20% (antes hasta +32%), y el resto de rarezas escalado (ver `data/exclusive.js`); los legendarios normales también bajan a +15–20% y los objetos de evento a +15–20%. Los objetos que ya tenían más usos que el nuevo máximo se recortan solos al arrancar (migración).
- **Cancelar:** el coste sigue siendo `12 × multiplicador × …`, así que baja con los nuevos multiplicadores (Trono: ~288 al inicio).
- `npm run expedition:ev` imprime supervivencia, EV por expedición (con el techo), pérdida esperada por el jefe y coste por uso del equipo.

## Tienda en un canal (estilo Drip)

1. `/set-store-channel canal:#tienda` → el bot comprueba sus permisos y publica una tarjeta por artículo (ordenadas por precio).
2. `/tienda-admin agregar` ahora acepta `imagen` (URL `https://` estable: tu CDN o un host de imágenes; los enlaces de adjuntos de Discord caducan). `/tienda-admin editar` permite cambiar precio, stock, descripción, imagen y visibilidad.
3. Cada compra, reembolso o edición actualiza la tarjeta (stock, *Agotado* con botón desactivado). Si ocultas un artículo, su tarjeta se borra. Si borras una tarjeta a mano, el bot la republica en el siguiente cambio. `/tienda-admin refrescar` reconstruye todo.
4. Cambiar de canal borra las tarjetas del canal anterior. `/set-store-channel desactivar:true` las quita todas. Se compra solo con el botón de la tarjeta.

## Logs de lootboxes

`/set-logs-channel canal:#premios everyone:true minimo:Todos` anuncia cada premio (las cajas vacías no se anuncian). `minimo` filtra por rareza; los NFT siempre se anuncian. `@everyone` solo en premios **épicos o legendarios** y **NFT de alto valor** (`/lootbox-admin nft-agregar alto-valor:true`, por defecto sí), con un máximo de **un ping por minuto y servidor** para evitar spam. El bot necesita el permiso *Mencionar @everyone* en ese canal; si falta, anuncia sin ping y te avisa al configurarlo. Los avisos privados para admins (pedidos de tienda, NFT por entregar) siguen yendo a `ADMIN_LOG_CHANNEL_ID`.

## Arsenal

`data/arsenal.js` es la fuente única: 10 armas y 10 armaduras por rareza (cada una con su bonus de supervivencia dentro de la banda de su rareza, y nombres ES/EN) más 1 casco por rareza. Los objetos de versiones anteriores **conservan su id y bonus**, así que los inventarios guardados siguen válidos. Al caer un objeto se elige primero la ranura (40% arma, 40% armadura, 20% casco, editable en `DROP_SLOT_WEIGHTS`) y luego un modelo al azar de esa rareza. Para añadir objetos: una fila `[id, nombreES, nombreEN]` en su grupo; `npm run check:i18n` valida que haya al menos 10 por tipo y rareza.

> Pediste cuatro rarezas (Común, Raro, Épico, Legendario); el juego ya tenía también *Poco común*, así que la rareza intermedia también tiene sus 10 + 10 en vez de quitarla (habría roto inventarios existentes).

## Venta y fusión
Desde `/inventario` con los botones **Vender** / **Fusionar** (los menús muestran precios y recetas).

- **Vender:** eliges el objeto y vendes 1 o todos los del mismo modelo. Precio por rareza: 8 / 25 / 80 / 250 / 800 Coinks (`SELL_PRICE`). La operación es atómica (no se puede vender dos veces la misma copia).
- **Fusionar:** N objetos del **mismo tipo y rareza** → 1 objeto aleatorio de la **rareza siguiente** (mismo tipo). Escala así (`FUSION` en `data/gameData.js`):

| Fusión | Objetos | Modelos distintos | Tarifa | Éxito |
|---|---|---|---|---|
| Común → Poco común | 3 | 1 | 0 | 100% |
| Poco común → Raro | 4 | 2 | 50 | 90% |
| Raro → Épico | 5 | 3 | 300 | 75% |
| Épico → Legendario | 6 | 4 | 1500 | 60% |

Si falla, se pierden los objetos y se devuelve el 50% de su valor de venta; la tarifa siempre se cobra. Para quitar el riesgo pon `chance: 1`. Los cascos (1 modelo por rareza) piden como máximo ese único modelo. Eliges tú qué copias consumir (el menú muestra primero un ejemplar de cada modelo para poder cumplir la variedad). El consumo de objetos y el cobro son **una sola operación atómica** contra tu saldo e inventario. Los Coinks y objetos quedan registrados en el libro contable (`item_sell`, `fusion_fee`, `fusion_consolation`).

## Primeros pasos con lo nuevo

- **Panel de wallets:** `/verificacion-panel` en el canal elegido. Los botones sobreviven a reinicios.
- **Desvincular:** `/wallet-desvincular usuario:@x direccion:(autocompleta) motivo:...`
- **Tienda:** `/tienda-admin agregar` (tipo *Rol* = entrega automática; *Manual* = pedido pendiente que un admin entrega con `/tienda-admin entregar`). Los pedidos manuales avisan en `ADMIN_LOG_CHANNEL_ID`.
- **Sorteos:** los sorteos antiguos (`/sorteo`) se reemplazaron por la **Lootbox Especial** (`/lootbox-panel`, ver v7.25).
- **NFT como premio de caja:** `/lootbox-admin nft-agregar` (1 registro = 1 NFT). Cuando alguien lo gana, queda reservado y se avisa a los admins; **tú lo envías a mano** a la wallet vinculada del ganador y lo marcas con `/lootbox-admin nft-entregar`. El bot **nunca custodia NFTs ni claves privadas**.
- **Balance de cajas:** edita `data/lootboxes.js` y ejecuta `npm run lootbox:ev` para ver probabilidades y retorno esperado antes de publicar. El panel de cajas muestra a los jugadores un resumen de las probabilidades.

## GIF / WEBP

Edita `data/media.json` (se recarga sin reiniciar). Cada clave admite varias entradas; se elige una al azar:

```json
"lootbox.legendary": ["https://tu-cdn.com/legendario.gif", "assets/lootbox/legendary.webp"]
```

- `https://…` se usa directo en el embed. `assets/…` adjunta un archivo local (solo dentro de `/assets`).
- Claves: `colorgame.start|win|lose`, `expedition.start[.zona]|survive[.zona][.rareza]|die[.zona]`, `lootbox.opening|common|uncommon|rare|epic|legendary|nft|nothing`, `giveaway.end`.
- Las más específicas tienen prioridad (`expedition.die.volcan` antes que `expedition.die`). Las vacías simplemente no muestran imagen.
- Usa enlaces estables (tu propio CDN o un archivo subido a Discord); los enlaces de buscadores de GIFs pueden caducar. Los GIF pesados (>8 MB) pueden no animarse en el embed.

## Idiomas y frases

`interaction.t('clave', { vars })` en todos los comandos. Prioridad: `/idioma` → idioma del cliente de Discord del usuario → idioma preferido del servidor → `DEFAULT_LANG`. Los avisos sin interacción (expedición que regresa, lootbox que termina) usan el idioma guardado al iniciarlos.

Los valores que son arrays en `locales/*.js` se eligen al azar: añade líneas para tener más variedad (por ejemplo `expedition.death.volcan`). Para una zona nueva, añade `zone.<id>`, `expedition.death.<id>` y `expedition.survive.<id>`. `npm run check:i18n` valida que ES y EN tengan las mismas claves y que no falte ninguna usada en el código.


## Estructura

```
index.js · deploy-commands.js · config.js
migrations/001-v2.js            # migración idempotente al arrancar
models/                         # User, Ledger, WalletLink, NftCollection, Expedition, ExpShopRotation, GameEvent, GuildConfig,
                                # ShopItem, ShopPurchase, Giveaway, NftPrize, LootboxLog, RolePanel, AuditLog
data/                           # gameData, arsenal, exclusive, events, lootboxes, media.json
locales/                        # es.js, en.js
utils/                          # economy, i18n, media, blockchain, confirm, permissions, adminLog, guildConfig, loader, helpers
services/                       # nftSync, expeditions, inventory, shop, storeSync, expShop, events, purchaseLog, autoroles, giveaways, lootbox, lootboxLog
tasks/                          # nftSyncTask, expeditionTask, giveawayTask, eventTask, expShopTask
events/                         # ready, interactionCreate (router + permisos)
commands/economy/ · commands/games/ · commands/nft/
scripts/                        # lootbox-ev, expedition-ev, check-i18n, migrate
```

Un comando puede declarar `components: [{ kind: 'button'|'modal'|'select', prefix, execute }]` (customId `prefijo:arg1:arg2`); el loader los registra solo. Aquí: `shop` (set-store-channel), `xshop` (set-expedition-shop-channel), `ar` (autoroles), `inv` (inventario), `slb`/`slp` (lootbox especial), `lb` (lootbox), `wl` (verificacion-panel).

## Instalación desde cero

Node.js 18.17+ (recomendado 20+). MongoDB Atlas: crea cluster, usuario y permite tu IP en *Network Access*. Discord Developer Portal: crea el bot, activa **Server Members Intent**, copia token y Application ID, e invítalo con `https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot%20applications.commands&permissions=268454912`. Sube el rol del bot por encima de los roles que vaya a gestionar.

```bash
npm install
cp .env.example .env      # rellena token, CLIENT_ID, GUILD_ID, MONGODB_URI, RPCs...
npm run deploy
npm start
```

## Notas de seguridad y límites

- **El panel de wallets no prueba que seas el dueño de la dirección** (Collab.Land sí, porque pide firmar un mensaje en una web). Aquí cualquiera puede escribir la dirección pública de otra persona. Mitigaciones incluidas: confirmación, una wallet = una cuenta, y `/wallet-desvincular` para corregir suplantaciones. Si los roles o los NFT premio tienen valor real, añade verificación por firma (SIWE) en el punto `onModalSubmit` de `verificacion-panel.js`.
- Los NFT premio exigen wallet vinculada y se entregan manualmente. Antes de entregar, comprueba la wallet y, si te preocupa la suplantación, verifica al ganador por otra vía.
- Las cajas son una mecánica de azar con premios de valor real (NFT). Si algún día los Coinks se pueden comprar con dinero, revisa la normativa de *loot boxes* de tus países. Las probabilidades son públicas en el panel de cajas.
- Roles por rasgo: requieren contratos ERC721Enumerable y metadatos accesibles. Ronin se trata como EVM. Usa RPC propios (Alchemy, Infura…).
- Las URIs de metadatos las define el contrato: el bot hace peticiones HTTP a ellas. Registra solo colecciones en las que confíes.
- Los premios en Coinks de la Lootbox Especial se pagan como máximo una vez por ganador, incluso si el bot se reinicia a mitad del reparto (en un caso extremo podría quedar sin pagar uno; el error se registra en consola).

## v7.16 — Panel fijo del Arcade + avisos de resultados

- `/arcade-panel` (admin): publica en el canal un panel permanente con un botón **Link** que abre `https://tu-url/arcade/` y un botón **🔑 Mi enlace personal** que entrega a cada usuario su enlace firmado (solo lo ve él). Tras subirlo ejecuta `npm run deploy`.
- Avisos automáticos de **Piggy Crash** y **Buscaminas** (nombre + Coinks ganados/perdidos) en el canal de `/set-logs-channel`. Variable opcional `ARCADE_LOG_MIN` (por defecto 0 = todas las partidas). Se envían una sola vez por partida y nunca retrasan ni rompen el juego.
- Sin cambios en la base de datos ni paquetes nuevos.

## v7.17 — Boosts con cargas en la Tienda de Expedición

- **Qué son:** consumibles cuya duración se mide en **expediciones** (cargas), no en horas. Dos tipos (`data/boosts.js`):
  - 💰 **Doble Botín**: x2 Coinks en cada expedición exitosa (extra máximo 1,500 Coinks por expedición; el techo de 35,000 sigue valiendo).
  - 🍀 **Amuleto de Suerte** (mejor loot): suerte de rareza x1.15 y +15 % de probabilidad de encontrar equipo.
- **Tienda:** cada 24 h (junto a los legendarios) aparece un pack de cada tipo (pequeño 4 cargas o grande 10 cargas, se sortea). Stock 5 por pack y servidor, máx. 1 por persona y rotación. Packs: x2 4/2,200 · 10/5,000; Suerte 4/2,800 · 10/6,300.
- **Cargas:** se guardan por usuario en `piggy.boosts.double` y `piggy.boosts.luck`. Se aplican solas y se gasta **1 carga de cada boost activo** cuando la expedición vuelve (sobreviva o no), en la misma operación atómica que el botín. Las expediciones canceladas no gastan.
- **Compras repetidas:** las cargas del mismo tipo **se acumulan hasta 20**. Si la compra superaría el tope, se rechaza **antes de cobrar** avisando cuántas te caben.
- **Dónde se ve:** tarjetas de la tienda, mensaje al enviar la expedición, resultado al volver, y `/inventario` (campo ⚡ Boosts).
- **Balance:** `npm run boost:ev` muestra el extra esperado por carga en cada zona y equipo. Con los valores actuales rinde ~+10 % a +40 % neto en Ruinas/Abismo/Trono con equipo, y pierde en zonas bajas (no se puede abusar en el Bosque).
- Sin migración: los usuarios existentes tienen 0 cargas por defecto y la rotación vigente recibe los boosts sola en el próximo minuto (sin tocar stock de legendarios).

## v7.18 — Piggy Survivor

- **Qué es:** minijuego de supervivencia estilo Vampire Survivors en la web (`/survivor/`). Comando `/survivor [piggie]` (enlace personal firmado, igual que `/arcade`) y botón Link en `/arcade-panel`. 5 oleadas + jefe final (Gran Verraco, 3 fases), 4 armas (maíz, herraduras y jamón orbitales, resoplido), 6 mejoras pasivas, cartas de 3 opciones al subir de nivel, teclado (WASD/flechas) y joystick táctil (horizontal y vertical).
- **Recompensas (Coinks)**, calculadas en el servidor: por oleada superada 250/350/500/700/900, 1 por baja (máx. 1.300) y 6.000 por derrotar al jefe. Victoria completa ≈ 9.900. Entrada 1.000 Coinks, 3 partidas con recompensa al día y tope diario de 30.000 (`SURVIVOR_ENTRY`, `SURVIVOR_DAILY_RUNS`, `SURVIVOR_DAILY_CAP`).
- **Leaderboard mensual:** se paga con `addCoinks` (tipo `survivor_win`), la misma ruta que usan las expediciones: suma a `coinks` y a `monthlyCoinks`. La entrada y los reembolsos no cuentan.
- **Anti-trampas:** el servidor registra el inicio (`SurvivorRun`) y al terminar valida tiempo (no puede superar el tiempo real), oleadas (la oleada N exige haber jugado su duración), bajas (presupuesto máximo de enemigos generados) y tiempo mínimo del jefe. Un resultado solo se acepta una vez y el pago es idempotente.
- **Logs:** aviso en el canal de `/set-logs-channel` al derrotar al jefe o cuando la recompensa llega a `SURVIVOR_LOG_MIN`.
- **Sprites:** carpeta `public/piggies/survivor/` (ver su README). **Balance:** `npm run survivor:sim`.
- Variables opcionales: `SURVIVOR_ENABLED`, `SURVIVOR_ENTRY`, `SURVIVOR_DAILY_RUNS`, `SURVIVOR_DAILY_CAP`, `SURVIVOR_LOG_MIN`. Tras subirlo: `npm run deploy` (comando nuevo `/survivor`).

## v7.18 — Piggy Survivor

- **Comando:** `/survivor [piggie:ID]` (ejecuta `npm run deploy`). Entrega un enlace personal firmado (misma seguridad que el Arcade) a `/survivor/`. El panel de `/arcade-panel` ahora tiene también un botón Link a Piggy Survivor.
- **Juego:** 5 oleadas (Claro, Cueva de Murciélagos, Pantano del Jabalí, Torre del Brujo, Noche Roja) + Gran Verraco (3 fases: anillos de balas, embestidas con aviso, espirales e invocaciones). Armas: Bellota (proyectil), Herradura y Jamón (orbitales), Bufido (onda); mejoras de velocidad, daño, cadencia, imán, vida y regeneración. Cartas de mejora al subir de nivel (1-2-3 o toque). WASD/flechas o joystick flotante táctil; lienzo horizontal y vertical.
- **Sprites:** `public/piggies/survivor/` (ver el README de esa carpeta). Todo es opcional: sin PNG se dibujan respaldos limpios.
- **Economía** (`public/survivor/config.js`, `REWARD`): oleadas 250/350/500/700/900, 1 por baja (máx. 1,300), jefe +6,000 (victoria completa ≈ 9,900). Entrada 1,000 Coinks, máx. 3 partidas con recompensa al día, tope diario 30,000. Preset moderado (~25k/día) en los comentarios de `config.js`.
- **Leaderboard:** el premio se abona con `addCoinks(type 'survivor_win')`, la misma vía que el resto; cuenta en `monthlyCoinks` y queda en el Ledger. La entrada (`survivor_entry`) es un gasto normal.
- **Anti-trampas:** `/start` registra la hora del servidor y cobra la entrada; `/finish` valida el tiempo (no puede superar al real), el tiempo mínimo por oleada y por jefe, el máximo de bajas posible según el balance y el formato. El premio lo calcula el servidor, solo se paga una vez (idempotente) y `reconcile` reintenta pagos y reembolsos. Resultados imposibles se descartan.
- **Logs:** en el canal de `/set-logs-channel` si derrotó al jefe o ganó ≥ `SURVIVOR_LOG_MIN` (400).
- **Variables opcionales:** `SURVIVOR_ENABLED`, `SURVIVOR_ENTRY`, `SURVIVOR_DAILY_RUNS`, `SURVIVOR_DAILY_CAP`, `SURVIVOR_LOG_MIN`. Balance: `npm run survivor:sim`.
- Nueva colección `survivorruns` (Mongoose la crea sola); sin migración.

### v7.20 — Survivor: ritmo, zona que se cierra y eventos; enlace de 1 hora
- **Enlace personal de 1 hora** (`web/arcade/auth.js`, `LINK_TTL_MS`): sigue siendo de un solo uso. Los textos de `/arcade`, `/arcade-panel`, `/survivor` y la web lo indican. La sesión (cookie) sigue durando 3 h.
- **Ritmo** (`public/survivor/config.js`, `PACE`): +15 % velocidad del Piggy, -12 % recarga de armas, +12 % giro orbital, +10 % velocidad de enemigos, +12 % aparición, gemas e imán más rápidos. Un solo objeto para subir/bajar todo; la validación anti-trampas hereda la frecuencia de aparición.
- **Zona segura** (`ZONE`): círculo que baja de 1050 a 880/760/650/560/490 px a lo largo de las 5 oleadas y a 450 en el jefe. Fuera: tick cada 0,5 s (6/8/10/12/14/16 vida por segundo según la etapa, sin invulnerabilidad). Se ve el borde punteado, el exterior en rojo, un aviso y una flecha hacia el centro.
- **Eventos** (`EVENTS`): uno cada ~38 s (el primero a los 25-35 s), siempre con aviso y barra de tiempo. Buenos: Frenesí, Imán gigante, Lluvia de curación, Escudo, Doble XP. Malos: Emboscada (con hueco libre y 1,5 s de aviso), Gravedad pesada, Niebla, Enemigos enfurecidos. Nunca dos malos seguidos, ninguno con menos del 40 % de vida y en el jefe solo salen buenos.
- **Balance:** `npm run survivor:sim 60 1 good` (el 3.er/4.º argumento son semilla y perfil). El bot bueno gana entre ~18 % (100 partidas) y ~33 % (otro lote de 40) según la semilla: en la línea de antes de la v7.20 (~20 %).

### v7.21 — Survivor: corrección de la victoria sobre el jefe + más caos
- **Bug corregido:** el servidor rechazaba victorias legítimas con `boss_too_fast`. `BOSS_MIN_SEC` valía 30 s, pero con armas altas el Gran Verraco cae en ~20-25 s. Ahora es 8 s (`public/survivor/config.js`). Reproducido con el motor real: 9 de 28 victorias rechazadas antes; 57 de 57 aceptadas ahora.
- **Red de seguridad** (`web/survivor/service.js`): si el rechazo viene de una cota del balance (`boss_too_fast`, `kills_over_budget`, `level_mismatch`) la entrada se devuelve (`survivor_refund`, idempotente, con reintento en `reconcile`) y la partida no gasta el cupo diario. Con datos manipulados (forma, tiempo, oleadas) se pierde la entrada como siempre. La web avisa del reembolso.
- **Ritmo:** picos de presión cada 20 s (x1,7 de aparición durante 7 s), ráfagas en pinza y estampida, nuevo Jabalí Cargador (aviso rojo y embestida), menos rampa al inicio y más vida en las oleadas 2-5 (x1,25) y en el jefe (4.200).
- **Sorpresas:** cofres (los sueltan los élites y el jefe al cambiar de fase; mejora gratis), barriles que sueltan gemas, curación, bomba o imán, pasiva Explosivo (explosiones en cadena), bellotas que rebotan y, con bellota nv2 + resoplido nv3, anillo de bellotas en cada onda.
- **Sensaciones:** sacudida de cámara (golpes, jefe, explosiones), destellos de color, onda de nivel, pulso al cerrarse la zona, borde de zona que se calienta con la oleada, flechas hacia los cofres.
- **Balance:** `npm run survivor:sim 40 700` -> bot bueno ≈ 28 % de victorias; ninguna partida del bot falla la validación.

### v7.22 — Survivor a 3 intentos al día + tienda rotativa con 4 boosts nuevos
- **Survivor:** `REWARD.dailyRuns` pasa de 5 a 3 (`public/survivor/config.js`; la web, `/survivor` y los textos leen ese valor, no hay números sueltos). El tope diario baja a 30.000 (3 victorias completas ≈ 29.700). `SURVIVOR_DAILY_RUNS` y `SURVIVOR_DAILY_CAP` siguen pudiendo sobrescribirlo desde Railway.
- **Tienda de Expedición:** cada rotación de 24 h vende ahora **3 de 6 boosts** con cargas (antes siempre x2 y Suerte); al menos 2 de los 3 son nuevos respecto al día anterior. Siguen 1 por persona y rotación, stock 5, máximo 20 cargas por tipo y 1 carga gastada por expedición completada. Todo en `data/boosts.js`.

| Boost | Efecto | Precio por carga | Para quién es rentable (EV por carga, `npm run boost:ev`) |
|---|---|---|---|
| 💰 Doble Botín | +100 % Coinks (extra máx. 1.500) | 550 / 500 | Ruinas+ con equipo (+12 … +71 %) |
| 🍀 Suerte | +15 % suerte y +15 % de drops | 700 / 630 | Abismo/Trono con equipo (+28 … +105 %) |
| 🛡️ Escudo de Ruta (nuevo) | +10 pts de supervivencia (techo de zona) y el jefe no puede robar | 1.000 / 900 | Trono (+19 … +47 %); en Abismo solo sin equipo |
| 🎲 Apuesta del Cerdito (nuevo) | -10 pts de supervivencia, +200 % Coinks (extra máx. 4.000) | 900 / 810 | Ruinas/Abismo con equipo (+5 … +52 %); con mala supervivencia pierde |
| 🔩 Remache de Taller (nuevo) | El objeto exclusivo que más cuesta por uso no gasta uso | 1.000 / 925 | Con equipo de tienda: vale 1.150 (épico) o 1.575 (legendario) |
| 🎰 Jackpot (nuevo) | 15 % de premio gordo: +300 % Coinks (extra máx. 4.500) | 300 / 275 | Abismo/Trono con equipo (+4 … +42 %), mucha varianza |

- **Por qué no rompe la economía:** los extras se SUMAN (no se encadenan) y el total sigue limitado por `MAX_COINKS_PER_EXPEDITION` (35.000). Ningún boost es rentable en Bosque/Cueva/Volcán, así que las expediciones bajas siguen siendo la base y las altas siguen necesitando equipo. El Remache solo protege UN objeto. Las cargas están limitadas por rotación (máx. 1 pack por persona y boost).
- **Archivos:** `services/expeditions.js` (aplica los efectos al resolver), `models/User.js` (4 contadores nuevos en `piggy.boosts`), `services/expShop.js` (rotación de 3 tipos), `services/boosts.js`, `locales/*`, `scripts/boost-ev.js`.


### v7.23 — Mini app unificada (/app): Arcade · Survivor · Piggy Whales

- **/app/** reúne en una sola web con pestañas el Arcade (Crash, Buscaminas, ranking), Piggy Survivor y el ranking de Piggy Whales. Cada pestaña muestra una descripción antes de jugar. Arcade y Survivor se cargan tal cual (iframes de `/arcade/` y `/survivor/`), así que conservan su validación, la sesión (enlace de 1 hora, cookie de 3 h) y las 3 partidas diarias de Survivor.
- **Whales (solo lectura):** `GET /api/whales?page=&size=` usa `computeTop`/`myRank` de `services/leaderboard.js` (misma fuente, mismas exclusiones y filtro de miembros del servidor que Discord). Top 100 paginado de 10 en 10, caché de 60 s. No toca el cálculo ni la publicación del panel de Discord.
- **Alias:** `/arcade/enter`, `/survivor/enter` (con `?p=`) siguen válidos y ahora redirigen a `/app/?tab=...`; `/arcade/` y `/survivor/` abiertos como página completa redirigen a `/app/`. Los comandos y avisos de Discord no cambian (los enlaces de `/arcade` y `/survivor` siguen funcionando).
- Sin variables nuevas: respeta `WEB_ENABLED`, `ARCADE_ENABLED` y `SURVIVOR_ENABLED`.

### v7.24 — Lootbox Especial (solo admin)

- **Gestión** desde el panel `/lootbox-panel` (v7.25). Solo admins (permiso Gestionar servidor + `SPECIAL_LOOTBOX_ADMIN_IDS` si lo defines).
- **Premios:** bolsa base de Coinks + entradas = pozo total en vivo; curva Top 5 editable (debe sumar 100 %); NFT opcionales solo en los puestos 1-3; premio cripto opcional (monto/red/nota/puesto). Los Coinks se acreditan solos (cuentan para el leaderboard mensual, tipo `special_lootbox_win`); NFT y cripto quedan como registros pendientes (`SpecialLootboxClaim`) con botón **Reclamar** para que el ganador deje su wallet y el botón **Reclamos** del panel para marcarlos entregados.
- **Entradas:** `costo` (0 = gratis), 1 ticket o varios (`max-tickets`). Cobro atómico con rollback/reembolso: un doble clic nunca cobra dos veces. `basePool` y `entriesPool` en MongoDB; `totalPool = basePool + entriesPool`.
- **Sorteo auditable:** `crypto.randomInt` ponderado por tickets, un puesto por usuario; se guarda en `SpecialLootbox.draw` la foto de participantes, cada tirada y su rango. Revelado escalonado por rareza (5.º → 1.º) en Discord y en la mini app.
- **Scheduler (60 s):** cierra y sortea lo vencido, paga, anuncia, reembolsa cancelaciones y avisa 1 h / 30 min antes (con ping de rol opcional). Todo con banderas en MongoDB (`endsAt`, `notified1h`, `notified30m`, `payoutDone`...): sobrevive a reinicios y no duplica.
- **Imagen:** `imagen-url` (https) o adjunto (se guarda en MongoDB y se sirve en `/slb/img/<id>`), con imagen por defecto. Banner en el embed y portada `object-fit: cover` en la pestaña **Lootbox** de `/app`.

### v7.25 — Panel de la Lootbox Especial y limpieza de sorteos

- **`/lootbox-panel [canal]`** (admin) publica (y fija, si puede) un embed con 4 botones: **Crear · Gestionar · Estado · Reclamos**. Sustituye a los subcomandos de `/lootbox-especial`, que ya no existe.
- **Crear:** modal con nombre, duración, bolsa base, precio | máx. tickets y curva Top 5 → crea un borrador y abre el gestor.
- **Gestionar:** menú para elegir la lootbox y un gestor (mensaje solo para ti) con **Datos**, **Curva y avisos** (1h / 30m), **Premios** (NFT puestos 1-3 y cripto monto | red | puesto + nota), **Imagen**, **Canales / rol** (menús de canal y rol), **Abrir**, **Cerrar y sortear** y **Cancelar y reembolsar** (ambos con confirmación).
- **Imagen:** URL https:// o el enlace de una imagen subida a Discord (se descarga y se guarda en MongoDB para que no caduque). Los modales de Discord no admiten adjuntos directos.
- **Reclamos:** lista de NFT/cripto pendientes con wallet y menú para marcarlos como entregados (hash/nota opcional).
- **Intacto:** modelos `SpecialLootbox`, `SpecialLootboxEntry` y `SpecialLootboxClaim`, pozo, sorteo auditable, avisos persistentes de 1 h / 30 min, botones públicos de los mensajes ya publicados y pestaña de la mini app.
- **Eliminado:** `/sorteo` y todo el sistema de giveaways (`commands/economy/sorteo.js`, `services/giveaways.js`, `tasks/giveawayTask.js`, `models/Giveaway.js`, textos `giveaway.*`, `config.giveaways`). La colección `giveaways` queda en MongoDB sin usarse (puedes borrarla); los sorteos activos al actualizar no se terminan ni se reembolsan, así que ciérralos antes.
- Ejecuta `npm run deploy` para quitar `/sorteo` y `/lootbox-especial` de Discord.

