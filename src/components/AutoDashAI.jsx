import { useEffect, useRef, useState } from "react";
import { useAuth } from "react-oidc-context";
import {
  Bot,
  Check,
  CircleAlert,
  LoaderCircle,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { readSavedAssistantMessages, validateAssistantProposal } from "../utils/autodashAI";
import "./AutoDashAI.css";

const STORAGE_KEY = "autodash-ai-conversation";
const INITIAL_MESSAGE = {
  id: "welcome",
  role: "assistant",
  text: "Hola, soy AutoDash AI. Puedo consultar los datos disponibles de navegación, mantenimiento, multimedia y batería.",
};
const API_URL = (import.meta.env.VITE_AUTODASH_AI_API_URL || "/autodash-ai-api")
  .replace(/\/+$/, "");

function createMessageId() {
  return globalThis.crypto?.randomUUID?.() || `message-${Date.now()}-${Math.random()}`;
}

function getSavedMessages() {
  try {
    const saved = readSavedAssistantMessages(window.localStorage, STORAGE_KEY);
    return {
      messages: saved.length
        ? saved.map((message, index) => ({ ...message, id: `saved-${index}` }))
        : [INITIAL_MESSAGE],
      error: "",
    };
  } catch {
    return {
      messages: [INITIAL_MESSAGE],
      error: "El navegador no permite acceder al almacenamiento local de la conversación.",
    };
  }
}

function proposalDescription(proposal, context) {
  const tasks = context.maintenance?.tasks || [];
  if (proposal.type === "create_task") {
    return `Crear “${proposal.title}” · ${proposal.category} · ${proposal.due}`;
  }
  if (proposal.type === "navigate_tab") return `Abrir la pestaña ${proposal.tab}`;
  if (proposal.type === "update_task_status") {
    const task = tasks.find((item) => item.id === proposal.task_id);
    const status = { todo: "Pendiente", doing: "En proceso", done: "Completada" }[proposal.status];
    return `Cambiar “${task?.title || "tarea"}” a ${status}`;
  }
  if (proposal.type === "delete_task") {
    const task = tasks.find((item) => item.id === proposal.task_id);
    return `Eliminar la tarea “${task?.title || "tarea"}”`;
  }
  if (proposal.type === "select_destination") {
    const destination = context.navigation?.destinations?.find(
      (item) => item.id === proposal.destination_id
    );
    return `Seleccionar destino ${destination?.name || "disponible"}${destination?.city ? ` · ${destination.city}` : ""}`;
  }
  if (proposal.type === "set_history_period") {
    return `Mostrar el historial de ${proposal.period === "week" ? "la semana" : "el mes"}`;
  }
  if (proposal.type === "set_background") return `Cambiar el color de fondo a ${proposal.color}`;
  if (proposal.type === "set_theme") {
    return `Cambiar al tema ${proposal.theme === "light" ? "claro" : "medianoche"}`;
  }
  if (proposal.type === "set_demo_gear") return `Cambiar la marcha de demostración a ${proposal.gear}`;
  if (proposal.type === "set_demo_speed") return `Fijar la velocidad de demostración en ${proposal.speed_kmh} km/h`;
  if (proposal.type === "set_battery_percent") {
    return `Fijar la batería estimada/manual en ${proposal.percent}% y reiniciar la distancia recorrida`;
  }
  if (proposal.type === "set_gps_tracking") {
    return proposal.enabled
      ? "Solicitar permiso para activar el GPS del navegador"
      : "Detener el seguimiento GPS";
  }
  if (proposal.type === "set_multimedia_mode") {
    return `Mostrar ${proposal.mode === "music" ? "música" : "radio online"}`;
  }
  if (proposal.type === "control_multimedia") {
    const actions = {
      pause: "Pausar la reproducción",
      resume: "Reanudar la reproducción",
      next: "Reproducir la siguiente canción",
      previous: "Reproducir la canción anterior",
    };
    return actions[proposal.action];
  }
  if (proposal.type === "set_multimedia_volume") {
    return `Cambiar el volumen a ${Math.round(proposal.volume * 100)}%`;
  }
  if (proposal.type === "seek_multimedia") {
    return `Ir al segundo ${proposal.seconds} de la vista previa`;
  }
  if (proposal.type === "play_multimedia") {
    return `Buscar “${proposal.query}” y reproducir el primer resultado de ${proposal.mode === "music" ? "música" : "radio"}`;
  }
  return `Preparar búsqueda de ${proposal.mode === "music" ? "música" : "radio"}: “${proposal.query}”`;
}

export function AutoDashAI({
  context,
  onApplyProposal,
  onNavigateTab,
  onSetHistoryPeriod,
  onSetMultimediaMode,
  onReadableSummary,
}) {
  const auth = useAuth();
  const accessToken = auth.user?.access_token;
  const [savedConversation] = useState(getSavedMessages);
  const [messages, setMessages] = useState(savedConversation.messages);
  const [input, setInput] = useState("");
  const [serverStatus, setServerStatus] = useState("connecting");
  const [serverReady, setServerReady] = useState(false);
  const [serverMessage, setServerMessage] = useState("");
  const [activity, setActivity] = useState("idle");
  const [errorMessage, setErrorMessage] = useState(savedConversation.error);
  const [pendingProposal, setPendingProposal] = useState(null);
  const [listening, setListening] = useState(false);
  const [speechSupported, setSpeechSupported] = useState(true);
  const [speechEnabled, setSpeechEnabled] = useState(true);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);
  const composerRef = useRef(null);
  const speechInputRef = useRef("");

  useEffect(() => {
    let active = true;
    let intervalId;

    async function checkServer() {
      if (active) setServerStatus("connecting");
      try {
        const response = await fetch(`${API_URL}/health`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || "El servicio local no respondió correctamente.");
        if (!active) return;
        setServerStatus("connected");
        setServerReady(Boolean(data.ready));
        setServerMessage(data.message || "");
      } catch {
        if (!active) return;
        setServerStatus("disconnected");
        setServerReady(false);
        setServerMessage("No se pudo conectar con el backend local de AutoDash AI.");
      }
    }

    void checkServer();
    intervalId = window.setInterval(checkServer, 30_000);
    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, activity]);

  useEffect(() => () => {
    recognitionRef.current?.abort();
    window.speechSynthesis?.cancel();
  }, []);

  function persistMessages(nextMessages) {
    const recentMessages = nextMessages.slice(-30);
    setMessages(recentMessages);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(recentMessages));
    } catch {
      setErrorMessage("No se pudo guardar la conversación en este navegador.");
    }
  }

  function stopSpeaking() {
    window.speechSynthesis?.cancel();
    if (activity === "responding") setActivity("idle");
  }

  function speak(text) {
    if (!speechEnabled) return;
    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance !== "function") {
      setErrorMessage("Este navegador no admite respuestas habladas; puedes leer la respuesta en pantalla.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "es-MX";
    utterance.onstart = () => setActivity("responding");
    utterance.onend = () => setActivity("idle");
    utterance.onerror = () => setActivity("idle");
    setActivity("responding");
    window.speechSynthesis.speak(utterance);
  }

  async function sendMessage(message = input) {
    const text = message.trim();
    if (!text || activity === "processing" || text.length > 2_000) return;

    const userMessage = { id: createMessageId(), role: "user", text };
    const history = messages
      .filter((item) => item.id !== "welcome")
      .slice(-12)
      .map(({ role, text: savedText }) => ({ role, text: savedText }));
    persistMessages([...messages, userMessage]);
    setInput("");
    setErrorMessage("");
    setPendingProposal(null);
    setActivity("processing");

    try {
      if (!accessToken) {
  setErrorMessage("Tu sesión ha expirado. Inicia sesión nuevamente.");
  setActivity("idle");
  return;
}

const headers = {
  "Content-Type": "application/json",
  Authorization: `Bearer ${accessToken}`,
};
      const response = await fetch(`${API_URL}/api/chat`, {
        method: "POST",
        headers,
        body: JSON.stringify({ message: text, history, context }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "El backend rechazó la solicitud.");
      if (typeof data.reply !== "string" || !data.reply.trim()) {
        throw new Error("El backend devolvió una respuesta inválida.");
      }

      const reply = data.reply.trim();
      persistMessages([
        ...messages,
        userMessage,
        { id: createMessageId(), role: "assistant", text: reply },
      ]);
      const proposal = validateAssistantProposal(data.proposal, context);
      if (data.proposal != null && !proposal) {
        setPendingProposal(null);
        setErrorMessage("La acción sugerida no es válida o ya no coincide con los datos actuales. No se ejecutó.");
      } else if (proposal?.type === "navigate_tab") {
        onNavigateTab(proposal.tab);
        setPendingProposal(null);
      } else if (proposal?.type === "set_history_period") {
        onSetHistoryPeriod(proposal.period);
        setPendingProposal(null);
      } else if (proposal?.type === "set_multimedia_mode") {
        onSetMultimediaMode(proposal.mode);
        setPendingProposal(null);
      } else {
        setPendingProposal(proposal ? { proposal, id: userMessage.id } : null);
      }
      setActivity("idle");
      speak(reply);
    } catch (error) {
      setActivity("error");
      const messageText = error instanceof Error ? error.message : "Ocurrió un error inesperado.";
      setErrorMessage(messageText);
    }
  }

  function toggleListening() {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setSpeechSupported(false);
      setErrorMessage("Este navegador no admite reconocimiento de voz. Puedes escribir tu instrucción.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "es-MX";
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.onstart = () => {
      setListening(true);
      setErrorMessage("");
      setActivity("listening");
    };
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim();
      if (transcript) {
        setInput(transcript);
        speechInputRef.current = transcript;
        composerRef.current?.requestSubmit();
      }
    };
    recognition.onerror = (event) => {
      setListening(false);
      setActivity("error");
      setErrorMessage(event.error === "not-allowed" || event.error === "service-not-allowed"
        ? "Permite el acceso al micrófono en tu navegador para usar la voz."
        : "No se pudo reconocer la voz. Inténtalo otra vez o escribe tu instrucción.");
    };
    recognition.onend = () => {
      setListening(false);
      setActivity((current) => current === "listening" ? "idle" : current);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setListening(false);
      setActivity("error");
      setErrorMessage("No se pudo iniciar el reconocimiento de voz. Comprueba los permisos del micrófono.");
    }
  }

  function clearConversation() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      setMessages([INITIAL_MESSAGE]);
      setErrorMessage("");
      setPendingProposal(null);
      setActivity("idle");
      stopSpeaking();
    } catch {
      setErrorMessage("No se pudo borrar la conversación local.");
    }
  }

  function confirmProposal() {
    if (!pendingProposal) return;
    const { proposal } = pendingProposal;
    const confirmed = onApplyProposal(proposal);
    if (!confirmed) {
      setErrorMessage("La propuesta ya no coincide con los datos actuales. Vuelve a consultar y revísala.");
      setPendingProposal(null);
      return;
    }
    persistMessages([
      ...messages,
      {
        id: createMessageId(),
        role: "assistant",
        text: `Acción confirmada: ${proposalDescription(proposal, context)}.`,
      },
    ]);
    setPendingProposal(null);
  }

  const statusLabel = listening
    ? "Escuchando"
    : activity === "processing"
      ? "Procesando"
      : activity === "responding"
        ? "Respondiendo"
        : activity === "error"
          ? "Error"
          : serverStatus === "connecting"
            ? "Conectando"
            : serverStatus === "disconnected"
              ? "Desconectado"
              : serverReady
                ? "Conectado"
                : "Configuración pendiente";
  useEffect(() => {
    if (!onReadableSummary) return;

    const recentConversation = messages.slice(-4).map((message) => {
      const speaker = message.role === "user" ? "Tú" : "AutoDash AI";
      return `${speaker}: ${message.text.slice(0, 500)}`;
    });
    const proposal = pendingProposal?.proposal;
    const proposalSummary = proposal
      ? `Propuesta pendiente: ${proposalDescription(proposal, {})}. Requiere confirmación.`
      : "";
    const summary = [
      `Estado de AutoDash AI: ${serverReady ? "conectado" : statusLabel.toLowerCase()}.`,
      ...recentConversation,
      proposalSummary,
    ].filter(Boolean).join(" ");

    onReadableSummary(summary);
  }, [messages, onReadableSummary, pendingProposal, serverReady, statusLabel]);
  const serverClass = serverStatus === "connected" ? (serverReady ? "connected" : "error") : serverStatus;
  const busy = activity === "processing";

  if (auth.isLoading) {
  return (
    <section className="autodash-ai">
      <p>Comprobando sesión de AutoDash AI...</p>
    </section>
  );
}

if (!auth.isAuthenticated) {
  return (
    <section className="autodash-ai" aria-label="Inicio de sesión de AutoDash AI">
      <div className="autodash-ai-server-note">
        <Sparkles size={20} />
        <span>Inicia sesión para utilizar AutoDash AI.</span>
      </div>

      {auth.error && (
        <div className="autodash-ai-error" role="alert">
          <CircleAlert size={17} />
          <span>{auth.error.message}</span>
        </div>
      )}

      <button
        type="button"
        onClick={() => void auth.signinRedirect()}
      >
        Iniciar sesión con Cognito
      </button>
    </section>
  );
}

  return (
    <section className="autodash-ai" aria-label="AutoDash AI">
      {serverMessage && !serverReady && (
        <div className="autodash-ai-server-note" role="status">
          <CircleAlert size={17} />
          <span>{serverMessage}</span>
        </div>
      )}

      <div className="autodash-ai-toolbar">
        <span><Sparkles size={16} /> Respuestas basadas en los datos actuales de tu tablero</span>
        <div>
          <div className={`autodash-ai-connection ${serverClass}`} role="status">
            <span />
            {statusLabel}
          </div>
          <button type="button" onClick={stopSpeaking} aria-label="Cancelar respuesta hablada" title="Cancelar respuesta hablada">
            <VolumeX size={17} />
            <span>Cancelar voz</span>
          </button>
          <button
  type="button"
  onClick={() => void auth.signoutRedirect()}
>
  Cerrar sesión
</button>
          <button type="button" onClick={clearConversation} aria-label="Borrar conversación local" title="Borrar conversación local">
            <RotateCcw size={16} />
            <span>Borrar chat</span>
          </button>
        </div>
      </div>

      <div className="autodash-ai-messages" aria-live="polite" aria-label="Conversación">
        {messages.map((message) => (
          <article className={`autodash-ai-message ${message.role}`} key={message.id}>
            {message.role === "assistant" && <span className="autodash-ai-message-icon"><Bot size={17} /></span>}
            <p>{message.text}</p>
          </article>
        ))}
        {busy && (
          <div className="autodash-ai-working" role="status">
            <LoaderCircle size={16} />
            <span>Procesando con OpenJarvis...</span>
          </div>
        )}
        {pendingProposal && (
          <div className="autodash-ai-proposal" key={pendingProposal.id}>
            <div>
              <span>PROPUESTA · REQUIERE TU CONFIRMACIÓN</span>
              <strong>{proposalDescription(pendingProposal.proposal, context)}</strong>
            </div>
            <button type="button" onClick={confirmProposal}><Check size={16} /> Confirmar</button>
            <button type="button" className="autodash-ai-dismiss" onClick={() => setPendingProposal(null)}>Cancelar</button>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {(errorMessage || (serverStatus === "disconnected" && !serverReady)) && (
        <div className="autodash-ai-error" role="alert">
          <CircleAlert size={17} />
          <span>{errorMessage || serverMessage}</span>
        </div>
      )}

      {speechSupported && !("SpeechRecognition" in window) && !("webkitSpeechRecognition" in window) && (
        <p className="autodash-ai-voice-note">El reconocimiento de voz no está disponible en este navegador; puedes seguir escribiendo.</p>
      )}

      <form
        ref={composerRef}
        className="autodash-ai-composer"
        onSubmit={(event) => {
          event.preventDefault();
          const message = speechInputRef.current || input;
          speechInputRef.current = "";
          void sendMessage(message);
        }}
      >
        <button
          className={`autodash-ai-mic ${listening ? "listening" : ""}`}
          type="button"
          onClick={toggleListening}
          aria-label={listening ? "Detener escucha" : "Hablar con AutoDash AI"}
          title={listening ? "Detener escucha" : "Reconocimiento de voz"}
        >
          {listening ? <MicOff size={21} /> : <Mic size={21} />}
        </button>
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          maxLength={2_000}
          aria-label="Instrucción para AutoDash AI"
          placeholder="Escribe una pregunta o instrucción..."
        />
        <button
          className="autodash-ai-send"
          type="submit"
          disabled={!input.trim() || busy}
          aria-label="Enviar instrucción"
        >
          <Send size={19} />
        </button>
        <button
          className="autodash-ai-speech-toggle"
          type="button"
          onClick={() => {
            if (speechEnabled) stopSpeaking();
            setSpeechEnabled((enabled) => !enabled);
          }}
          aria-label={speechEnabled ? "Desactivar voz" : "Activar voz"}
          title={speechEnabled ? "Desactivar respuestas habladas" : "Activar respuestas habladas"}
        >
          {speechEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
      </form>
      <p className="autodash-ai-disclaimer">
        No hay control físico del vehículo. Revisa y confirma cualquier cambio antes de aplicarlo.
      </p>
    </section>
  );
}
