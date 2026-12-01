const TASK_STATUSES = new Set(["todo", "doing", "done"]);
const TASK_CATEGORIES = new Set(["Vehículo", "Personal", "Hogar", "Trabajo"]);
const APP_TABS = new Set([
  "Inicio",
  "Navegación",
  "Multimedia",
  "Historial de consumo",
  "Vehículo",
  "Mantenimiento",
  "AUTODASH AI",
]);

export function validateAssistantProposal(proposal, context = {}) {
  if (!proposal || typeof proposal !== "object" || Array.isArray(proposal)) return null;
  const tasks = Array.isArray(context) ? context : context.maintenance?.tasks || [];

  if (proposal.type === "create_task") {
    const title = typeof proposal.title === "string" ? proposal.title.trim() : "";
    const due = typeof proposal.due === "string" ? proposal.due.trim() : "";
    if (
      !title
      || title.length > 120
      || !TASK_CATEGORIES.has(proposal.category)
      || !due
      || due.length > 50
    ) return null;
    return { type: "create_task", title, category: proposal.category, due };
  }

  if (proposal.type === "navigate_tab") {
    if (!APP_TABS.has(proposal.tab)) return null;
    if (context.available_tabs && !context.available_tabs.includes(proposal.tab)) return null;
    return { type: "navigate_tab", tab: proposal.tab };
  }

  if (proposal.type === "update_task_status") {
    if (
      typeof proposal.task_id !== "string"
      || !TASK_STATUSES.has(proposal.status)
      || !tasks.some((task) => task.id === proposal.task_id)
    ) return null;
    return { type: "update_task_status", task_id: proposal.task_id, status: proposal.status };
  }

  if (proposal.type === "delete_task") {
    if (typeof proposal.task_id !== "string" || !tasks.some((task) => task.id === proposal.task_id)) {
      return null;
    }
    return { type: "delete_task", task_id: proposal.task_id };
  }

  if (proposal.type === "select_destination") {
    const destinations = context.navigation?.destinations || [];
    if (
      typeof proposal.destination_id !== "string"
      || !destinations.some((destination) => destination.id === proposal.destination_id)
    ) return null;
    return { type: "select_destination", destination_id: proposal.destination_id };
  }

  if (proposal.type === "set_history_period") {
    if (!["week", "month"].includes(proposal.period)) return null;
    return { type: "set_history_period", period: proposal.period };
  }

  if (proposal.type === "set_background") {
    if (
      typeof proposal.color !== "string"
      || !/^#[0-9a-f]{6}$/i.test(proposal.color)
    ) return null;
    return { type: "set_background", color: proposal.color };
  }

  if (proposal.type === "set_theme") {
    if (!["midnight", "light"].includes(proposal.theme) || proposal.theme === context.theme) return null;
    return { type: "set_theme", theme: proposal.theme };
  }

  if (proposal.type === "set_demo_gear") {
    if (!["P", "R", "N", "D"].includes(proposal.gear)) return null;
    return { type: "set_demo_gear", gear: proposal.gear };
  }

  if (proposal.type === "set_demo_speed") {
    if (
      !Number.isInteger(proposal.speed_kmh)
      || proposal.speed_kmh < 0
      || proposal.speed_kmh > 120
      || context.vehicle?.gps_tracking !== false
    ) return null;
    return { type: "set_demo_speed", speed_kmh: proposal.speed_kmh };
  }

  if (proposal.type === "set_battery_percent") {
    if (!Number.isInteger(proposal.percent) || proposal.percent < 0 || proposal.percent > 100) return null;
    return { type: "set_battery_percent", percent: proposal.percent };
  }

  if (proposal.type === "set_gps_tracking") {
    if (
      typeof proposal.enabled !== "boolean"
      || typeof context.vehicle?.gps_tracking !== "boolean"
      || proposal.enabled === context.vehicle.gps_tracking
    ) return null;
    return { type: "set_gps_tracking", enabled: proposal.enabled };
  }

  if (proposal.type === "set_multimedia_mode") {
    if (
      !["music", "radio"].includes(proposal.mode)
    ) return null;
    return { type: "set_multimedia_mode", mode: proposal.mode };
  }

  if (proposal.type === "control_multimedia") {
    const media = context.multimedia;
    if (!media?.available || !media.selected) return null;
    if (proposal.action === "pause" && media.playing) {
      return { type: "control_multimedia", action: "pause" };
    }
    if (proposal.action === "resume" && !media.playing) {
      return { type: "control_multimedia", action: "resume" };
    }
    if (
      ["next", "previous"].includes(proposal.action)
      && media.mode === "music"
      && media.tracks_available > 1
    ) return { type: "control_multimedia", action: proposal.action };
    return null;
  }

  if (proposal.type === "set_multimedia_volume") {
    if (
      !context.multimedia?.available
      || typeof proposal.volume !== "number"
      || !Number.isFinite(proposal.volume)
      || proposal.volume < 0
      || proposal.volume > 1
    ) return null;
    return { type: "set_multimedia_volume", volume: proposal.volume };
  }

  if (proposal.type === "seek_multimedia") {
    if (
      !context.multimedia?.available
      || context.multimedia.mode !== "music"
      || !context.multimedia.selected
      || !Number.isInteger(proposal.seconds)
      || proposal.seconds < 0
      || proposal.seconds > 30
    ) return null;
    return { type: "seek_multimedia", seconds: proposal.seconds };
  }

  if (proposal.type === "search_multimedia" || proposal.type === "play_multimedia") {
    const query = typeof proposal.query === "string" ? proposal.query.trim() : "";
    if (!query || query.length > 120 || !["music", "radio"].includes(proposal.mode)) return null;
    return { type: proposal.type, query, mode: proposal.mode };
  }

  return null;
}

export function readSavedAssistantMessages(storage, key) {
  const savedValue = storage.getItem(key);
  let stored;
  try {
    stored = JSON.parse(savedValue || "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(stored)) return [];
  return stored
    .filter((message) => (
      message
      && ["user", "assistant"].includes(message.role)
      && typeof message.text === "string"
    ))
    .slice(-30)
    .map(({ role, text }) => ({ role, text: text.slice(0, 4_000) }));
}
