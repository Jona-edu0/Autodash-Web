# AutoDash AI

AutoDash AI agrega una vista de conversación a AutoDash Web y usa OpenJarvis como capa de inferencia. El navegador se comunica por HTTP local con un adaptador FastAPI; las credenciales de Gemini permanecen en el backend.

## Arquitectura

```text
React/Vite (127.0.0.1:5173)
  └─ proxy HTTPS local → FastAPI (127.0.0.1:8001, HTTP)
       └─ SDK oficial Jarvis → engine cloud de OpenJarvis → Google Gemini
```

- OpenJarvis se instala desde su repositorio oficial en `backend/openjarvis-runtime`, aislado y excluido de Git.
- El motor usa el extra oficial `inference-google`; no se instala Ollama ni se descargan modelos locales.
- `GOOGLE_API_KEY` se carga únicamente en Python desde el `.env` local. No uses un prefijo `VITE_` para secretos.
- La URL del adaptador se puede cambiar con `VITE_AUTODASH_AI_API_URL`; en desarrollo Vite usa un proxy de mismo origen para evitar contenido mixto entre HTTPS y HTTP local. La variable solo contiene una dirección pública de servicio, no un secreto.
- El backend escucha en loopback, restringe CORS, valida los esquemas, limita el cuerpo a 32 KiB y aplica 20 solicitudes por minuto por cliente.
- El backend recibe una instantánea acotada de navegación, clima, historial, métricas del vehículo, Kanban, multimedia, batería estimada, GPS y controles de demostración. Los datos del historial y las métricas estáticas de vehículo se identifican como simulados. No registra conversaciones ni ejecuta herramientas del sistema.
- AutoDash AI puede cambiar de pestaña y de filtros de vista directamente. Las propuestas de cambios —tareas, destinos, GPS, batería/velocidad/marcha de demostración, tema/fondo y controles de reproducción— se validan en backend y React, y requieren confirmación explícita. Los cambios de tareas conservan `autodash-kanban-tasks` en `localStorage`.
- Cuando se solicitan por AutoDash AI, las búsquedas de Deezer y Radio Browser requieren confirmación. También la requieren la reproducción, el volumen, el avance y los controles de pista/emisora; al reproducir una búsqueda se intenta iniciar el primer resultado y se muestran los errores del reproductor.
- El contexto se limita a destinos disponibles y datos ya presentes; no se inventan rutas ni ubicaciones. GPS solo solicita la geolocalización del navegador tras confirmación. Marcha, velocidad y batería siguen siendo controles/estimaciones de interfaz, no control físico del vehículo.
- El reproductor Multimedia permanece montado al cambiar de pestaña para conservar selección y reproducción, y permitir que AutoDash AI opere sus controles cuando corresponda.
- La conversación del asistente se guarda localmente con la clave `autodash-ai-conversation`; “Borrar chat” la elimina.
- El reconocimiento se inicia solo al pulsar el micrófono. SpeechRecognition y SpeechSynthesis usan `es-MX`; se puede cancelar la voz y seguir por texto.

## Compatibilidad verificada en documentación oficial

OpenJarvis declara Python 3.11–3.13 y Rust estable para su extensión nativa. La instalación oficial para Python usa `uv sync` y `uv run maturin develop`; Gemini está en el extra `inference-google`, y el servidor OpenAI-compatible en `server`. Este proyecto usa el SDK Python documentado (`Jarvis.ask`) y no asume rutas HTTP internas de OpenJarvis.

Fuentes consultadas:

- [Repositorio OpenJarvis](https://github.com/open-jarvis/OpenJarvis)
- [Documentación OpenJarvis](https://open-jarvis.github.io/OpenJarvis/)
- [Instalación](https://open-jarvis.github.io/OpenJarvis/getting-started/installation/)
- [Configuración](https://open-jarvis.github.io/OpenJarvis/getting-started/configuration/)
- [SDK Python](https://open-jarvis.github.io/OpenJarvis/user-guide/python-sdk/)

## Inicio rápido en Windows

1. Instala Python 3.11–3.13, `uv`, Git, Rust estable con Cargo y Node.js 22.12+ (o 20.19+).
2. Ejecuta `scripts\install-autodash-ai.ps1` desde PowerShell.
3. Copia `.env.example` a `.env` si aún no existe y coloca `GOOGLE_API_KEY` allí. Conserva cualquier variable local que ya tengas.
4. Ejecuta `scripts\start-autodash.ps1`. Se abrirán consolas locales independientes para FastAPI y Vite.
5. Abre `https://localhost:5173/Autodash-Web/` y permite el micrófono solo cuando pulses el botón de voz.

También se pueden ejecutar `scripts\start-autodash-ai-backend.ps1` y `scripts\start-autodash-frontend.ps1` en consolas separadas. Consulta [AUTODASH_AI_INSTALLATION.md](./AUTODASH_AI_INSTALLATION.md) para requisitos, configuración y solución de problemas.

## Ejecutar el backend con Docker

La imagen fija Python 3.12, la revisión de OpenJarvis `6656b7fed28e2ff1efa4e77987cf351f2d71eec0` y las dependencias de `uv.lock` y `Cargo.lock` de esa revisión. Durante la compilación, instala `inference-google` y `server`, compila `openjarvis_rust` con maturin 1.16.0 y ejecuta las pruebas del backend. La imagen runtime no contiene Git, Cargo, Rust ni el entorno de compilación. El tag de la imagen base y los paquetes del sistema de Debian pueden actualizarse; por eso esta configuración fija versiones del proyecto, pero no promete builds idénticos byte por byte.

Desde la raíz del repositorio:

```powershell
docker build -t autodash-ai-backend:local .
```

Para introducir la clave sin escribirla en el comando ni guardarla en la imagen, solicítala en la sesión de PowerShell y pásala al proceso del contenedor:

```powershell
$secret = Read-Host "GOOGLE_API_KEY" -AsSecureString
$pointer = [IntPtr]::Zero
try {
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
  $env:GOOGLE_API_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  docker run --rm --name autodash-ai-backend `
    --publish 127.0.0.1:8001:8001 `
    --env GOOGLE_API_KEY `
    autodash-ai-backend:local
} finally {
  if ($pointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  }
  Remove-Item Env:GOOGLE_API_KEY -ErrorAction SilentlyContinue
  $secret.Dispose()
}
```

El contenedor escucha internamente en `0.0.0.0`; el puerto publicado queda limitado a `127.0.0.1` en el equipo local. `PORT` usa `8001` por defecto y puede establecerse al ejecutar el contenedor. `AUTODASH_OPENJARVIS_CONFIG` puede apuntar a otro archivo TOML que esté disponible dentro del contenedor. CORS se configura mediante `AUTODASH_AI_CORS_ORIGINS`; CORS no sustituye autenticación.

Con el contenedor en ejecución, comprueba el estado desde otra consola:

```powershell
Invoke-RestMethod http://127.0.0.1:8001/health
```

No se publica el backend en Internet mediante estos comandos. No configures `GOOGLE_API_KEY` ni `AUTODASH_AI_BEARER_TOKEN` en variables `VITE_*` ni en el frontend. Para AWS App Runner quedará pendiente configurar el puerto del servicio, sus secretos, el origen CORS del frontend y autenticación de usuarios.

## Preparación para despliegue futuro

No está desplegado. Para un futuro backend remoto, configura `VITE_AUTODASH_AI_API_URL` con una URL HTTPS pública, restringe `AUTODASH_AI_CORS_ORIGINS` al origen del frontend y añade autenticación de usuario en el gateway/backend. El token bearer opcional del adaptador es una medida de transición, no sustituye OAuth/sesiones para un despliegue público. Nunca compiles la clave de Gemini en Vite.

## Pruebas y limitaciones

`npm run build` finalizó correctamente; las 11 pruebas Node y las 16 pruebas del backend pasaron, incluidas las comprobaciones nuevas de arranque, `/health` e invocación del SDK OpenJarvis. `npm run lint` no añadió avisos nuevos; mantiene avisos preexistentes en `App.jsx`. La interfaz se probó para navegación sin confirmación, alta de tarea con confirmación, cambio de modo multimedia y búsqueda confirmada en Deezer.

No se envió una consulta de inferencia a Gemini durante esta validación. El CLI de Docker no está disponible en el entorno de trabajo, por lo que la imagen ni su compilación Linux/Rust se pudieron ejecutar aquí; el `Dockerfile` corre las pruebas e importa `openjarvis_rust` durante `docker build` para bloquear una compilación fallida. La reproducción de audio y los permisos de ubicación dependen del navegador y se deben autorizar al confirmar la propuesta. El build mantiene el aviso existente de chunks de JavaScript superiores a 500 kB. No se realizó ningún despliegue, publicación ni commit.
