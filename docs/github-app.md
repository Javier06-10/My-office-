# Registrar la GitHub App de MyOficina

Una App por despliegue (la registra el **operador**, no cada usuario). Cada organización de MyOficina la
instala luego en su cuenta de GitHub desde **GitHub** en la cabecera.

## 1. Crear la App
GitHub → Settings → Developer settings → **GitHub Apps → New GitHub App**:

| Campo | Valor |
|---|---|
| Homepage URL | La URL pública de tu MyOficina |
| Callback URL | `https://<tu-dominio>/api/github/setup` |
| Setup URL | `https://<tu-dominio>/api/github/setup` |
| ✅ Request user authorization (OAuth) during installation | **Activado** (obligatorio: así se verifica que quien instala es dueño de la instalación) |
| Webhook | Desactivado (no se usa) |
| Permisos de repositorio | **Contents: Read and write**, **Pull requests: Read and write**, **Metadata: Read-only** |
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
