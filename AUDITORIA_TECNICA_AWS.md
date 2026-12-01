# Auditoría técnica para preparar AutoDash Web para AWS

**Estado:** auditoría estática actualizada tras preparar el backend para Docker. No implica que se haya construido la imagen ni desplegado el servicio. No se incluyen valores de claves ni tokens.

## 1. Estructura principal

- `src/`: frontend React, componentes de interfaz, hook GPS y utilidades.
- `backend/autodash_ai/`: adaptador FastAPI de AutoDash AI.
- `backend/tests/`: pruebas del adaptador.
- `backend/openjarvis-runtime/`: checkout local de OpenJarvis, ignorado por Git. En el entorno revisado estaba en `main`, revisión `6656b7f`; el instalador no fija una revisión.
- `scripts/`: scripts PowerShell para instalación e inicio locales.
- `public/`: iconos y modelo 3D.
- `dist/`: salida compilada del frontend.

El proyecto ya incluye un `Dockerfile` multi-stage y `.dockerignore`. No hay Docker Compose ni configuración de AWS App Runner.

## 2. Tecnologías

- **Frontend:** React 19, JavaScript/JSX, Vite 8 y CSS; Leaflet/React Leaflet, MapLibre, Three.js y otras dependencias visuales.
- **Backend:** Python 3.11–3.13, FastAPI, Uvicorn, Pydantic y `python-dotenv`.
- **IA:** SDK Python de OpenJarvis, con motor cloud de Google Gemini.
- **CI:** Oxlint y GitHub Actions. El workflow actual compila y publica el frontend en GitHub Pages; no despliega el backend.

Las dependencias del frontend están en `package.json` y `package-lock.json`; incluyen React, Vite, `@vitejs/plugin-react`, Oxlint, Leaflet, MapLibre, Three.js y `hls.js`. El backend declara FastAPI, Uvicorn y `python-dotenv` en `backend/requirements.txt`. OpenJarvis se instala aparte y requiere su runtime Python y una extensión nativa Rust/PyO3.

Archivos de configuración relevantes: `vite.config.js`, `.env.example`, `.gitignore`, `.oxlintrc.json`, `backend/openjarvis.config.example.toml` y `.github/workflows/deploy.yml`.

## 3. Ubicación de OpenJarvis y AutoDash AI

- Entrada del backend: `backend/autodash_ai/app.py`, objeto ASGI `autodash_ai.app:app`.
- Interfaz web: `src/components/AutoDashAI.jsx`.
- Validaciones de propuestas: `src/utils/autodashAI.js`.
- Adaptador: el backend importa `Jarvis` y llama a `Jarvis.ask`.
- Configuración de OpenJarvis: `backend/openjarvis.config.example.toml`.
- Runtime clonado: `backend/openjarvis-runtime/`, separado del adaptador y excluido de Git; no es un servicio HTTP independiente.

## 4–5. Inicio y puerto actuales

El script local es `scripts/start-autodash-ai-backend.ps1`. Desde la carpeta `backend`, ejecuta:

```powershell
.\openjarvis-runtime\.venv\Scripts\python.exe -m uvicorn autodash_ai.app:app --host 127.0.0.1 --port 8001
```

El backend usa el puerto `8001`, fijado en el script. No hay variable de entorno para cambiarlo. El proceso local escucha en `127.0.0.1`. Vite reenvía `/autodash-ai-api` al backend por HTTP local, según `vite.config.js`.

## 6–7. Dependencias, configuración y variables de entorno

| Variable | Uso | ¿Secreta? |
| --- | --- | --- |
| `GOOGLE_API_KEY` | Credencial de Google Gemini, leída por el backend. | **Sí** |
| `VITE_OPENWEATHER_API_KEY` | Clave de OpenWeather consumida desde el frontend. | **Sí; Vite puede incorporarla al JavaScript público del build** |
| `AUTODASH_AI_BEARER_TOKEN` | Token bearer opcional para `/api/chat`. | **Sí**, si se configura |
| `PORT` | Puerto de escucha del backend; predeterminado `8001`. | No |
| `AUTODASH_AI_HOST` | Host de escucha; local predeterminado `127.0.0.1`, Docker `0.0.0.0`. | No |
| `VITE_AUTODASH_AI_API_URL` | URL base del backend para el frontend. | No |
| `AUTODASH_AI_CORS_ORIGINS` | Orígenes CORS permitidos, separados por comas. | No |
| `AUTODASH_OPENJARVIS_CONFIG` | Ruta opcional al TOML de OpenJarvis. | No |
| `AUTODASH_AI_LOG_LEVEL` | Nivel de logging. | No |
| `VITE_MAPBOX_TOKEN` | Figura en `.env.example`, pero no se encontró uso en el frontend revisado. | Tratar como secreto si se usa como token privado |

`.env` está excluido por `.gitignore`. No añadir claves a documentación, al frontend ni a Git. En AWS, las credenciales del backend deben configurarse como secretos del servicio; no deben incluirse en la imagen. Las variables `VITE_*` pueden quedar visibles para los usuarios del navegador.

## 8. APIs externas y comunicación

El backend media las consultas de AutoDash AI: recibe un mensaje, hasta 12 turnos previos y una instantánea del tablero; OpenJarvis envía la consulta a Google Gemini. Las otras integraciones se realizan directamente desde el navegador:

- **OpenWeather:** clima si está configurada su clave. Open-Meteo se consulta como respaldo para el índice UV.
- **OpenStreetMap:** mosaicos del mapa.
- **OSRM:** cálculo de rutas.
- **Deezer:** búsqueda de música mediante JSONP.
- **Radio Browser:** búsqueda de emisoras; la reproducción ocurre en el cliente.
- `src/utils/weather.js` contiene otro cliente de Open-Meteo, pero no se encontró importado por la aplicación principal durante esta revisión.

## 9–10. Almacenamiento y funciones que requieren persistencia

No se encontró base de datos ni almacenamiento persistente en el backend. El frontend usa `localStorage` para:

- tareas Kanban (`autodash-kanban-tasks`);
- color de fondo (`autodash-background`);
- conversación de AutoDash AI (`autodash-ai-conversation`).

Esos datos no se comparten entre navegadores o dispositivos. GPS, navegación, batería y reproductor son estado local. El historial de consumo y varias métricas del vehículo son datos simulados. No hay sincronización de cuentas ni persistencia central implementada.

Para compartir tareas, conversaciones o preferencias entre la web, un APK y un EXE se necesitarían autenticación, una API con autorización por usuario y almacenamiento remoto. Los datos simulados no deben tratarse como telemetría real. GPS y reproducción multimedia continúan siendo funciones del dispositivo salvo que se diseñe expresamente otra experiencia.

## 11. Docker y App Runner

FastAPI se prepara para ejecutarse en contenedor mediante `Dockerfile`:

- La etapa de build fija Python 3.12, revisión OpenJarvis `6656b7fed28e2ff1efa4e77987cf351f2d71eec0`, maturin 1.16.0 y sincroniza dependencias con el `uv.lock` de esa revisión. La extensión `openjarvis_rust` se compila desde `rust/crates/openjarvis-python/Cargo.toml`.
- OpenJarvis también versiona `rust/Cargo.lock`; maturin se ejecuta con `--locked`. El tag de la imagen Python y los paquetes APT no están fijados por digest/versión exacta, así que las versiones del proyecto son repetibles, pero no se garantiza una imagen idéntica byte por byte.
- El runtime usa el mismo Python base, copia el entorno virtual y ejecuta como usuario no root. La clave Gemini no se incluye en la imagen.
- El contenedor establece `AUTODASH_AI_HOST=0.0.0.0`; `PORT` usa `8001` por defecto. El arranque local mantiene loopback. Se puede seleccionar otra configuración TOML con `AUTODASH_OPENJARVIS_CONFIG`.
- `.dockerignore` excluye secretos, `.env`, runtimes virtuales locales, el checkout local de OpenJarvis, `.git`, dependencias del frontend, builds y cachés.
- CORS continúa configurándose mediante `AUTODASH_AI_CORS_ORIGINS`; se debe usar el origen HTTPS exacto del frontend. CORS no es autenticación.
- El frontend debe compilar con `VITE_AUTODASH_AI_API_URL` apuntando al backend HTTPS remoto. Su valor predeterminado actual es para desarrollo local.
- El límite de solicitudes sigue en memoria del proceso; no se comparte entre instancias ni sobrevive a reinicios.
- No se pudo construir ni iniciar la imagen en el entorno de auditoría porque el ejecutable `docker` no está disponible. La compilación Docker queda pendiente en una máquina con Docker.

## 12–13. Riesgos de seguridad e incompatibilidades

- `VITE_OPENWEATHER_API_KEY` es consumida por código cliente y puede aparecer en el bundle público. Restringirla según las capacidades del proveedor o mover esa llamada al backend.
- Si `AUTODASH_AI_BEARER_TOKEN` no está configurado, `/api/chat` acepta solicitudes sin autenticación. `/health` también es público. El token opcional es compartido y no sustituye autenticación de usuarios.
- CORS limita ciertos accesos desde navegadores, pero no impide llamadas directas al API ni autentica clientes. La configuración local no basta para producción.
- Pydantic valida campos, tipos, rangos y valores permitidos. El middleware comprueba `Content-Length` para el límite de tamaño, pero no implementa un límite de lectura por streaming.
- El rate limit es local al proceso y usa la IP del cliente observada por la aplicación; debe revisarse detrás de un proxy y en despliegues con varias instancias.
- Los mensajes, el historial y parte del contexto del tablero —incluida información de ubicación si está presente— se envían a Gemini. Debe definirse el tratamiento de esos datos para usuarios reales.
- App Runner aún no está configurado. Antes de desplegar se deben definir el puerto del servicio, secretos, orígenes CORS, autenticación de usuarios y persistencia requerida.

## 14. Archivos que podrían requerir cambios en una fase futura

Sin cambios realizados en esta auditoría, los candidatos son:

1. Construir y probar el `Dockerfile` en un entorno con Docker disponible.
2. Crear configuración de App Runner y establecer `PORT`, secretos y el comando de inicio del contenedor.
3. Configurar CORS para los orígenes exactos de producción y añadir autenticación de usuarios antes de exponer el API.
4. Configurar el build del frontend con la URL HTTPS remota y, si se desea CI/CD a AWS, añadir un workflow separado del actual de GitHub Pages.
5. Si se requiere sincronización entre dispositivos, diseñar y añadir autenticación, almacenamiento persistente y endpoints de usuario; después adaptar `src/App.jsx` y `src/components/AutoDashAI.jsx`.

El APK de Android y el EXE de Windows todavía no están presentes en este repositorio. Su conexión al backend compartido queda pendiente de su implementación y de definir el mecanismo de autenticación.
