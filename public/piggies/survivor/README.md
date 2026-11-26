# Sprites de Piggy Survivor

Sube aquí tus PNG (transparentes). Se sirven en `https://TU-DOMINIO/piggies/survivor/<nombre>.png`
(si usas `PIGGIES_DIR`/Volume, la carpeta es `<PIGGIES_DIR>/survivor/`). **Todos son opcionales**: lo que falte se dibuja con un
respaldo limpio, así que el juego funciona desde el primer minuto. Reemplaza el archivo y recarga la página (Ctrl+F5).

| Archivo | Qué es | Tamaño recomendado | Se dibuja a |
|---|---|---|---|
| `player.png` | Piggy jugable | 100×100 (o tira de N frames: 100·N × 100) | 80 px |
| `enemy-rat.png` | Rata (oleadas 1-5) | 100×100 | 58 px |
| `enemy-bat.png` | Murciélago (zigzag) | 100×100 | 52 px |
| `enemy-boar.png` | Jabalí (resistente) | 100×100 | 84 px |
| `enemy-wizard.png` | Brujo (dispara) | 100×100 | 70 px |
| `enemy-brute.png` | Verraco élite (con barra de vida) | 100×100 | 110 px |
| `boss.png` | Gran Verraco (jefe final) | 200×200 (o 100×100) | 240 px |
| `orbit-horseshoe.png` | Ítem orbital interior | 48×48 | 40 px |
| `orbit-ham.png` | Ítem orbital exterior | 48×48 | 44 px |
| `proj-acorn.png` | Proyectil del Piggy | 24×24 | 22 px |
| `proj-enemy.png` | Proyectil enemigo | 24×24 | 24 px |
| `proj-boss.png` | Proyectil del jefe | 24×24 | 24 px |
| `gem.png` | Gema de experiencia | 20×20 | 20 px (28 las grandes) |
| `bg.png` | Baldosa de fondo que se repite (opcional) | 256×256 | — |

Los PNG pequeños se dibujan sin suavizado (pixel art nítido). Los enemigos miran a la derecha; el juego los voltea solo.

## Animación
- **Tira horizontal**: si `player.png` mide 400×100 son 4 frames; decláralo en `sprites.json` (`"player": { "frames": 4, "fps": 8 }`). El Piggy usa el
  primer frame cuando está quieto y toda la tira al moverse.
- **Usar un Piggie de tu colección**: `/survivor piggie:150` abre el juego con la hoja `/piggies/sprites/150.png` (4 columnas, frames 91×100,
  idle 1-4 y caminar 5-12, según `public/piggies/sprite-config.json`). Tiene prioridad sobre `player.png`.

## Hitboxes
Las hitboxes son círculos más pequeños que el dibujo (el juego perdona los roces), así que no importa si tu arte tiene bordes vacíos.
Los tamaños en pantalla y el radio de las órbitas (95 y 150 px, sin solaparse con el Piggy) están en `public/survivor/config.js`.
