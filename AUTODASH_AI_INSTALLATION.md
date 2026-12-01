# Instalación y configuración local de AutoDash AI

## Requisitos para Windows

- Windows PowerShell.
- Node.js 22.12+ o 20.19+ y npm, para la versión de Vite del proyecto.
- Git.
- Python 3.11, 3.12 o 3.13 (OpenJarvis no declara soporte para Python 3.14).
- `uv` y Rust estable con Cargo. OpenJarvis requiere la extensión nativa PyO3/Rust.
- Una clave de Google Gemini para consultas al proveedor. No se requiere GPU, Ollama ni pesos de modelos locales.

El instalador verifica los requisitos antes de instalar paquetes o clonar OpenJarvis. Si falta alguno, termina sin modificar dependencias. El equipo puede instalar versiones compatibles y volver a intentarlo después.

## Instalar

Desde la raíz del proyecto:

```powershell
.\scripts\install-autodash-ai.ps1
```

El script clona únicamente el repositorio oficial en `backend\openjarvis-runtime`, instala las dependencias oficiales documentadas con `uv sync --extra inference-google --extra server`, compila la extensión con `maturin develop` e instala las dependencias del adaptador. No descarga modelos locales ni instala Ollama.

## Credenciales privadas

1. Crea `.env` a partir de `.env.example` si el proyecto aún no tiene uno.
2. Añade tu clave en la variable backend `GOOGLE_API_KEY` en `.env`.
3. No pegues la clave en el frontend, en variables `VITE_*`, ni en documentación o commits.

El backend carga `.env` local con `python-dotenv`. La clave no se devuelve en `/health`; solo se indica si está configurada. El frontend nunca contacta Gemini directamente. La clave no se solicita ni se instala automáticamente.

`backend\openjarvis.config.example.toml` usa la configuración documentada de OpenJarvis: motor `cloud`, proveedor Google y modelo `gemini-3.5-flash-lite`, recomendado por Google para proyectos nuevos. El acceso a `gemini-2.5-flash` está limitado a usuarios existentes; consulta el [catálogo oficial de modelos](https://ai.google.dev/gemini-api/docs/models). Se puede seleccionar otro modelo Google oficialmente disponible ajustando `default_model` y `MODEL_ID` en el adaptador, de forma consistente.

## Iniciar servicios

Para iniciar ambos en consolas separadas:

```powershell
.\scripts\start-autodash.ps1
```

O ejecuta por separado:

```powershell
.\scripts\start-autodash-ai-backend.ps1
.\scripts\start-autodash-frontend.ps1
```

El backend se limita a `127.0.0.1:8001`. Vite se limita a `127.0.0.1` y usa el certificado local configurado por el proyecto. El endpoint de comprobación local es `http://127.0.0.1:8001/health`; el chat usa `POST /api/chat`.

La URL del backend del navegador se configura mediante `VITE_AUTODASH_AI_API_URL` (por defecto `/autodash-ai-api`). En desarrollo, Vite reenvía esa ruta al backend HTTP local para evitar una solicitud HTTP de contenido mixto desde la página HTTPS. Esta variable no es secreta. Para una futura API remota, usa una URL HTTPS y reinicia Vite.

## Módulos y acciones

- Navegación: ubicación y destino seleccionados, distancia/tiempo solo si existe una ruta calculada, y origen de la ruta real (OSRM) o simulada (estimación local).
- Mantenimiento: instantánea de tareas del Kanban actual. Alta y cambio de estado requieren confirmar la propuesta en pantalla y se guardan usando la misma clave existente `autodash-kanban-tasks`.
- Multimedia: opciones integradas Deezer y Radio Browser. Una propuesta puede llevar a Multimedia con la búsqueda rellenada; la búsqueda se lanza desde el formulario de ese módulo. AutoDash AI no reproduce audio.
- Batería: se comparte el porcentaje estimado de la interfaz y una nota que aclara que no existe conexión física al vehículo.

El modelo nunca recibe herramientas de sistema. El backend no acepta código ni comandos; valida mensajes, historial, instantáneas y propuestas por listas permitidas.

## Voz, privacidad y seguridad

- El botón de micrófono inicia reconocimiento manual de una sola instrucción. No hay escucha permanente.
- El idioma de reconocimiento y síntesis es `es-MX`. El navegador puede requerir HTTPS/localhost y permiso explícito.
- Si SpeechRecognition no está disponible, el cuadro de texto sigue funcionando.
- El historial del chat se guarda en `localStorage` del navegador; “Borrar chat” lo elimina. Los turnos enviados al modelo se limitan a un historial reciente acotado.
- Cada solicitud envía a Gemini el mensaje, un historial reciente y una instantánea acotada de los datos visibles del tablero. No incluyas información sensible en las tareas o mensajes que no quieras enviar al proveedor.
- CORS acepta solo orígenes localhost/127.0.0.1 de Vite por defecto. El servicio no escucha en interfaces de red.
- Para un despliegue futuro, añade HTTPS, autenticación de usuario/sesión, límites de uso del proveedor y orígenes frontend exactos. El token bearer opcional del backend es solo una protección básica; no guardes un token permanente en variables `VITE_*`.

## Errores habituales

- **Python incompatible:** usa Python 3.11–3.13; 3.14 no está soportado actualmente por OpenJarvis.
- **Falta `uv` o Rust/Cargo:** instálalos desde sus fuentes oficiales y vuelve a correr el instalador. No se instala ningún paquete hasta que la comprobación pase.
- **`ready: false` en `/health`:** verifica la instalación OpenJarvis, la ruta de configuración y `GOOGLE_API_KEY` en el `.env` del backend.
- **Error de Gemini:** revisa la clave, el acceso habilitado a Gemini API, la cuota y el identificador de modelo; el mensaje de API no incluye secretos.
- **No hay voz:** concede permiso de micrófono; si el navegador no soporta SpeechRecognition, usa texto.
- **CORS:** deja Vite en localhost o añade explícitamente el origen exacto a `AUTODASH_AI_CORS_ORIGINS`.

## Fuentes oficiales

- [Instalación OpenJarvis](https://open-jarvis.github.io/OpenJarvis/getting-started/installation/)
- [Configuración OpenJarvis](https://open-jarvis.github.io/OpenJarvis/getting-started/configuration/)
- [SDK Python OpenJarvis](https://open-jarvis.github.io/OpenJarvis/user-guide/python-sdk/)
- [Repositorio OpenJarvis](https://github.com/open-jarvis/OpenJarvis)

## Verificación de esta entrega

- `npm run build`: correcto. Vite mantiene el aviso de chunks mayores a 500 kB.
- `npm run lint`: termina correctamente; muestra seis advertencias existentes en `src/App.jsx`, fuera de los nuevos componentes de AutoDash AI.
- Pruebas Node para las propuestas y el historial local: 3 correctas.
- Cuatro pruebas `unittest` del adaptador (respuestas controladas, contexto estricto y configuración ausente) están incluidas y el instalador las ejecuta después de instalar dependencias; no se pudieron ejecutar en este entorno porque FastAPI no está instalado.
- Sintaxis Python comprobada con Python 3.12.7 y sintaxis de los cuatro scripts PowerShell comprobada.
- Vite respondió HTTP 200 por HTTPS local. El proxy de IA respondió 502 al no estar iniciado el backend.
- Python 3.12 está instalado, pero faltan `uv`, Rust y Cargo. El instalador lo detectó y no instaló dependencias. FastAPI no está disponible en ese entorno.
- No se inició OpenJarvis, no se consultó Gemini y no se probó el micrófono ni SpeechSynthesis en navegador. Esas pruebas requieren instalar los requisitos compatibles, configurar la clave en `.env` y conceder permisos locales al navegador.
- No se desplegó ni publicó ningún cambio.
