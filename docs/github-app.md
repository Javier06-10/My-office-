# Registrar la GitHub App de MyOficina

Una App por despliegue (la registra el **operador**, no cada usuario). Cada organización de MyOficina la
instala luego en su cuenta de GitHub desde **Conectores → GitHub**.

## Atajo: crearla con un clic
Si la instancia tiene **una sola organización** (o `MYOFICINA_ALLOW_GITHUB_MANIFEST=true`) y no hay variables
`GITHUB_APP_*`, en **Conectores → GitHub** aparece «Crear la GitHub App con un clic»: usa el flujo *app manifest*
de GitHub con todo rellenado (permisos mínimos, sin webhooks). Las credenciales se guardan cifradas con
`ENCRYPTION_KEY` en `.data/github-app.enc` (fuera de git) y se pasa directo a instalarla. «Continuar con GitHub»
en el inicio de sesión necesita **reiniciar el servidor** tras crearla. Si defines las variables `GITHUB_APP_*`,
mandan sobre el fichero. Para hacerlo a mano, sigue los pasos de abajo.

## 1. Crear la App
GitHub → Settings → Developer settings → **GitHub Apps → New GitHub App**:

| Campo | Valor |
|---|---|
| Homepage URL | La URL pública de tu MyOficina |
| Callback URLs | `https://<tu-dominio>/api/github/setup` **y** `https://<tu-dominio>/api/auth/callback/github` (la segunda es para «Continuar con GitHub») |
| Setup URL | `https://<tu-dominio>/api/github/setup` |
| ✅ Request user authorization (OAuth) during installation | **Activado** (obligatorio: así se verifica que quien instala es dueño de la instalación) |
| Webhook | Desactivado (no se usa) |
| Permisos de repositorio | **Contents: Read and write**, **Pull requests: Read and write**, **Issues: Read-only**, **Metadata: Read-only** |
| Permisos de cuenta | **Email addresses: Read-only** (para crear la cuenta con «Continuar con GitHub») |
| ✅ Expire user authorization tokens | Activado (los tokens de usuario se renuevan solos) |
| Where can this GitHub App be installed? | Any account (o solo la tuya, para pruebas) |

## 2. Variables de entorno
De la página de la App:

```
GITHUB_APP_ID=123456                 # "App ID"
GITHUB_APP_SLUG=myoficina-tuempresa  # el final de https://github.com/apps/<slug>
GITHUB_APP_CLIENT_ID=Iv1.xxxxx       # "Client ID"
GITHUB_APP_CLIENT_SECRET=xxxxx       # "Generate a new client secret"
GITHUB_APP_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----"
```
La clave privada se genera en "Private keys". Puede ir en una línea con `\n` escapados.

## 3. Cómo se usa
1. Un admin de la organización pulsa **Conectar GitHub** → instala la App y elige repositorios.
2. GitHub vuelve a `/api/github/setup` con `installation_id`, `code` y nuestro `state` firmado. MyOficina
   comprueba el `state` (organización + usuario + caducidad), que la sesión es de ese admin y, con el `code`,
   que ese usuario tiene acceso a la instalación. Solo entonces la vincula.
3. En cada equipo de código se elige el repositorio y la rama base.
4. Al terminar una tarea, el PR lo abre el usuario con un botón (o automáticamente si el equipo lo eligió):
   rama `myoficina/<tarea>-<id>`, un commit con todos los cambios, PR contra la rama base.

## Ejecución de código (sandbox)
- `MYOFICINA_SANDBOX=just-bash` (por defecto): bash simulado en memoria. Lee/busca/edita; **no** ejecuta tests.
- `MYOFICINA_SANDBOX=vercel`: Vercel Sandbox (microVM). Ejecuta tests. Necesita las credenciales de Vercel
  que use `@vercel/sandbox` (en Vercel, OIDC automático; fuera, `VERCEL_TOKEN`, `VERCEL_TEAM_ID`, `VERCEL_PROJECT_ID`).

## Iniciar sesión e importar repos (como Vercel/Render)
- «Continuar con GitHub» en el login/registro usa el OAuth de esta misma App. Quien entra con correo puede
  vincular GitHub después (al importar un repo o en **GitHub**). Los tokens de usuario se guardan cifrados.
- En cada equipo: **Importar repositorio de Git** → elige cuenta, busca y pulsa **Importar**. MyOficina vuelve a
  comprobar en el servidor, con el token del usuario, que tiene acceso a esa instalación y a ese repo.
- Una organización puede vincular varias cuentas de GitHub (personal, empresa…).

## Agentes con el MCP de GitHub
En las tareas de un equipo con repo, los agentes reciben las herramientas del servidor MCP oficial de GitHub
(`https://api.githubcopilot.com/mcp/`) en **solo lectura** (`X-MCP-Readonly`) con los toolsets
`repos,pull_requests,issues` y un token de instalación limitado a ese repo con permisos de lectura.
La documentación de GitHub no confirma que ese servidor acepte tokens de instalación; si los rechaza, se usa el
token de GitHub del usuario que encargó la tarea. Desactivar: `MYOFICINA_GITHUB_MCP=off`.
