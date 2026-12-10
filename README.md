# Syobon Action Extra+ Server

Servidor multiplayer + Global Levels para **Syobon Action Extra+**.

## Rutas disponibles

- `GET  /`                     → Estado del servidor
- `GET  /api/rooms?mode=Online` → Lista de salas públicas
- `GET  /api/rooms/code/:code` → Buscar sala por código
- `POST /api/rooms`            → Crear sala
- `GET  /api/levels`           → Lista de niveles globales
- `POST /api/levels`           → Publicar nivel

## Cómo desplegar en Render (gratis)

1. Sube este repositorio a GitHub (ya lo tienes).
2. Entra a [https://render.com](https://render.com) e inicia sesión con GitHub.
3. **New +** → **Web Service**
4. Conecta este repositorio.
5. Configuración:
   - **Name**: syobon-action-server (o el que quieras)
   - **Runtime**: Node
   - **Build Command**: `npm install`
   - **Start Command**: `node server.js`
   - **Instance Type**: Free
6. Crea el servicio.
7. Cuando termine, copia la URL (ejemplo: `https://syobon-action-server.onrender.com`)
8. Pon esa URL en el juego (en `player_data.ini` o en el Create del menú).

## Notas

- Las salas se borran automáticamente después de 30 minutos sin actividad.
- Los niveles se guardan en memoria (se pierden al reiniciar el servidor).
- El plan Free de Render se duerme tras ~15 min de inactividad y se despierta solo cuando alguien entra.
