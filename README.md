# Boleto al Vuelo — Vida en Señas Villa Nueva

Sistema de tickets digitales con código QR de un solo uso, pensado para ventas
presenciales sin papel. Un cajero registra el pedido y genera un ticket con
QR; la persona de entrega escanea o escribe el código para confirmar la
entrega, y ese ticket queda invalidado para siempre. Un panel de
administrador controla el menú, los precios, los usuarios y el historial
completo de ventas.

## Arquitectura

- **Backend:** Node.js + Express, exponiendo una API REST en `/api/*`.
- **Base de datos:** PostgreSQL (pensado para el plan gratuito de
  [Neon](https://neon.tech), que **sí conserva los datos entre reinicios**,
  a diferencia del disco local de la mayoría de hostings gratuitos).
- **Frontend:** HTML + CSS + JavaScript sin frameworks, servido como archivos
  estáticos desde el mismo servidor Express y consumiendo la API con `fetch`.
- **Autenticación:** sesiones de servidor (`express-session`) con contraseñas
  (PIN) guardadas cifradas con `bcrypt` — nunca en texto plano.
- **Códigos QR:** generados en el navegador con la librería
  [`qrcode-generator`](https://github.com/kazuhikoarase/qrcode-generator)
  (incluida en `public/qrcode-lib.js`, sin llamadas a servicios externos).

## Roles

| Rol | Puede | No puede |
|---|---|---|
| **Caja** (2 usuarios) | Generar tickets, ver su propio historial | Validar/entregar tickets, editar menú o usuarios |
| **Entrega** (2 usuarios) | Buscar un ticket por código y confirmar la entrega (una sola vez) | Generar tickets, editar menú o usuarios |
| **Admin** (1 usuario) | Ver el resumen de ventas, historial completo, exportar CSV, editar menú, editar usuarios/contraseñas, anular tickets | — |

La separación de roles es intencional: si la misma persona pudiera generar
*y* entregar un ticket, se podría inventar tickets falsos. Por eso Caja no
valida y Entrega no genera.

### Usuarios y PIN por defecto

| Usuario | Rol | PIN |
|---|---|---|
| Administrador | admin | 1234 |
| Caja 1 | caja | 1111 |
| Caja 2 | caja | 2222 |
| Entrega 1 | entrega | 3333 |
| Entrega 2 | entrega | 4444 |

**Cambiá estos PIN antes de usar el sistema en serio**, desde
Admin → Usuarios (dejá el campo de contraseña vacío para no cambiarla).

## 1. Crear la base de datos gratis (Neon)

1. Entrá a **https://neon.tech** y creá una cuenta gratis (no pide tarjeta).
2. Creá un proyecto nuevo (cualquier nombre y región).
3. En el dashboard del proyecto, copiá el **Connection string** (empieza con
   `postgresql://...`). Asegurate de copiar la versión que incluye
   `?sslmode=require` al final.

## 2. Probarlo en tu computadora

```bash
npm install
cp .env.example .env
# Editá .env y pegá tu connection string de Neon en DATABASE_URL
npm start
```

Abrí `http://localhost:3000` en el navegador. La primera vez que arranca,
crea automáticamente las tablas y los 5 usuarios de la tabla de arriba.

## 3. Publicarlo en la web (Render, gratis)

1. Subí esta carpeta a un repositorio de GitHub (podés usar GitHub Desktop o:
   ```bash
   git init
   git add .
   git commit -m "Sistema de tickets Vida en Señas"
   git remote add origin <la URL de tu repo vacío en GitHub>
   git push -u origin main
   ```
   El `.gitignore` ya excluye `node_modules` y tu archivo `.env` (nunca subas
   tu `.env` a GitHub, porque ahí queda tu contraseña de base de datos).
2. Entrá a **https://render.com**, creá una cuenta gratis (no pide tarjeta) y
   elegí **New → Web Service**.
3. Conectá tu repositorio de GitHub.
4. Configurá:
   - **Language / Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
5. En la sección **Environment Variables**, agregá:
   - `DATABASE_URL` = tu connection string de Neon
   - `SESSION_SECRET` = cualquier texto largo y secreto que inventes
6. Hacé clic en **Create Web Service**. Cuando termine el deploy, tu sistema
   queda publicado en una URL como `https://tu-app.onrender.com` — esa es la
   URL que entregás para la universidad.

### Nota sobre el plan gratuito de Render

El servicio gratis de Render "se duerme" después de 15 minutos sin uso, y
tarda unos segundos en despertar la primera vez que alguien vuelve a
entrar. Esto es solo el *servidor* — como la base de datos vive en Neon (no
en el disco de Render), **los tickets, usuarios y menú no se pierden** cuando
esto pasa.

## Endpoints de la API

| Método | Ruta | Rol requerido | Descripción |
|---|---|---|---|
| GET | `/api/users` | público | Lista de usuarios (para la pantalla de login) |
| GET | `/api/business` | público | Nombre de la organización |
| POST | `/api/login` | público | `{ userId, pin }` → inicia sesión |
| POST | `/api/logout` | — | Cierra sesión |
| GET | `/api/me` | sesión activa | Usuario de la sesión actual |
| GET | `/api/menu` | sesión activa | Lista del menú |
| PUT | `/api/menu` | admin | Reemplaza el menú completo |
| GET | `/api/admin/users` | admin | Lista de usuarios |
| PUT | `/api/admin/users` | admin | Actualiza nombre/PIN de usuarios |
| PUT | `/api/settings/business` | admin | Cambia el nombre de la organización |
| POST | `/api/tickets` | caja | Crea un ticket nuevo |
| GET | `/api/tickets/mine` | sesión activa | Tickets propios (creados o entregados) |
| GET | `/api/tickets` | admin | Todos los tickets |
| GET | `/api/tickets/lookup/:code` | entrega, admin | Busca un ticket por código |
| POST | `/api/tickets/:code/redeem` | entrega | Marca un ticket como entregado (una sola vez) |
| POST | `/api/tickets/:code/void` | admin | Anula un ticket vigente |
| GET | `/api/tickets/export.csv` | admin | Descarga el historial en CSV |
| GET | `/api/public/ticket/:code` | público | Vista de comprobante para el QR del cliente |
| GET | `/api/summary` | sesión activa | Estadísticas según el rol |

## Cómo se evita que un ticket se use dos veces

La operación de entrega no es "leer y luego escribir": es un solo `UPDATE`
en la base de datos con la condición `WHERE code = ... AND status = 'valido'`.
Si dos personas de entrega intentan confirmar el mismo ticket al mismo
tiempo, la base de datos solo deja pasar a una (`rowCount` da 1) y a la otra
le responde que ya fue entregado (`rowCount` da 0) — sin condiciones de
carrera. Esto está probado en `test-api.js` disparando 5 confirmaciones
simultáneas contra el mismo ticket.

## Pruebas incluidas

- `test-api.js` — prueba de integración contra la API real (HTTP), incluida
  la prueba de concurrencia descrita arriba. Necesita el servidor corriendo
  en el puerto 3311 (`PORT=3311 npm start`).
- `test-browser.js` — prueba de extremo a extremo con un navegador real
  (Playwright): inicia sesión, genera un ticket, lo entrega y confirma que
  no se puede volver a entregar, todo haciendo clic en la interfaz real.
