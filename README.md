# Agenda para salones

Cada salón tiene su cuenta, su panel de citas y su página pública de reservas (`/s/nombre-del-salon`).

## Publicar en Render
1. Sube esta carpeta a un repositorio privado de GitHub.
2. En Render: **New > Blueprint** y elige el repositorio. `render.yaml` crea el servidor y la base de datos.
3. En el servicio, abre **Environment** y copia `CODIGO_REGISTRO`. Es el código de invitación para crear cuentas.
4. Entra a `https://tu-sitio/registro` y crea la cuenta del salón con ese código.

## Correr en una computadora
Necesita Node.js 22 o más nuevo y PostgreSQL.

    npm install
    DATABASE_URL=postgres://usuario@localhost:5432/agenda CODIGO_REGISTRO=PILOTO npm start

## Variables
| Variable | Para qué |
|---|---|
| `DATABASE_URL` | Conexión a PostgreSQL. Obligatoria. |
| `CODIGO_REGISTRO` | Código de invitación. Sin ella nadie puede crear cuentas. |
| `NODE_ENV=production` | Obligatoria en internet: activa cookies seguras. |
| `PORT` | Puerto; 3000 si no se indica. |

## Tareas comunes
- **Un salón olvidó su contraseña:** `npm run clave -- correo@salon.com` da una temporal.
- **Comida, vacaciones o permisos de un estilista:** crea una cita en ese horario (cliente: "Comida"). Deja de ofrecerse en línea.
- **Pruebas:** `TEST_DATABASE_URL=postgres://.../prueba npm test`. Borra el contenido de esa base; nunca uses la real.

## Pendiente
Recordatorios por WhatsApp, cobro de la suscripción, recuperar contraseña por correo y revisión legal del aviso de privacidad.
