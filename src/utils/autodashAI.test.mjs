import assert from "node:assert/strict";
import test from "node:test";
import { readSavedAssistantMessages, validateAssistantProposal } from "./autodashAI.js";

test("validates only bounded task creation proposals", () => {
  assert.deepEqual(
    validateAssistantProposal({
      type: "create_task",
      title: "Revisar neumáticos",
      category: "Vehículo",
      due: "Hoy",
    }),
    {
      type: "create_task",
      title: "Revisar neumáticos",
      category: "Vehículo",
      due: "Hoy",
    },
  );
  assert.equal(validateAssistantProposal({
    type: "create_task",
    title: "Tarea",
    category: "PowerShell",
    due: "Hoy",
  }), null);
});

test("accepts status changes only for tasks present in the current Kanban snapshot", () => {
  const tasks = [{ id: "task-1", title: "Revisar", status: "todo" }];
  assert.deepEqual(
    validateAssistantProposal({
      type: "update_task_status",
      task_id: "task-1",
      status: "done",
    }, { maintenance: { tasks } }),
    { type: "update_task_status", task_id: "task-1", status: "done" },
  );
  assert.equal(validateAssistantProposal({
    type: "update_task_status",
    task_id: "unknown",
    status: "done",
  }, { maintenance: { tasks } }), null);
  assert.deepEqual(
    validateAssistantProposal({ type: "delete_task", task_id: "task-1" }, {
      maintenance: { tasks },
    }),
    { type: "delete_task", task_id: "task-1" },
  );
  assert.equal(validateAssistantProposal({ type: "delete_task", task_id: "unknown" }, {
    maintenance: { tasks },
  }), null);
});

test("allows only known app tabs and available navigation destinations", () => {
  const context = {
    available_tabs: ["Inicio", "Navegación"],
    navigation: { destinations: [{ id: "centro" }] },
  };
  assert.deepEqual(
    validateAssistantProposal({ type: "navigate_tab", tab: "Navegación" }, context),
    { type: "navigate_tab", tab: "Navegación" },
  );
  assert.equal(validateAssistantProposal({ type: "navigate_tab", tab: "Ajustes" }, context), null);
  assert.deepEqual(
    validateAssistantProposal({ type: "select_destination", destination_id: "centro" }, context),
    { type: "select_destination", destination_id: "centro" },
  );
  assert.equal(validateAssistantProposal({ type: "select_destination", destination_id: "unknown" }, context), null);
});

test("rejects unconfirmed proposals with invalid bounds or stale GPS state", () => {
  const context = {
    background_options: ["#dfe7ee"],
    theme: "midnight",
    vehicle: { gps_tracking: false },
  };
  assert.deepEqual(
    validateAssistantProposal({ type: "set_demo_speed", speed_kmh: 120 }, context),
    { type: "set_demo_speed", speed_kmh: 120 },
  );
  assert.equal(validateAssistantProposal({ type: "set_demo_speed", speed_kmh: 121 }, context), null);
  assert.equal(validateAssistantProposal({ type: "set_demo_speed", speed_kmh: 40 }, {
    vehicle: { gps_tracking: true },
  }), null);
  assert.deepEqual(
    validateAssistantProposal({ type: "set_background", color: "#dfe7ee" }, context),
    { type: "set_background", color: "#dfe7ee" },
  );
  assert.deepEqual(
    validateAssistantProposal({ type: "set_background", color: "#ffffff" }, context),
    { type: "set_background", color: "#ffffff" },
  );
  assert.equal(validateAssistantProposal({ type: "set_background", color: "red" }, context), null);
  assert.deepEqual(
    validateAssistantProposal({ type: "set_theme", theme: "light" }, context),
    { type: "set_theme", theme: "light" },
  );
  assert.equal(validateAssistantProposal({ type: "set_theme", theme: "midnight" }, context), null);
  assert.equal(validateAssistantProposal({ type: "set_gps_tracking", enabled: false }, context), null);
});

test("validates multimedia controls against the current player state", () => {
  const context = {
    multimedia: {
      available: true,
      mode: "music",
      selected: true,
      playing: true,
      tracks_available: 3,
    },
  };
  assert.deepEqual(
    validateAssistantProposal({ type: "control_multimedia", action: "pause" }, context),
    { type: "control_multimedia", action: "pause" },
  );
  assert.deepEqual(
    validateAssistantProposal({ type: "seek_multimedia", seconds: 15 }, context),
    { type: "seek_multimedia", seconds: 15 },
  );
  assert.equal(validateAssistantProposal({ type: "control_multimedia", action: "resume" }, context), null);
  assert.equal(validateAssistantProposal({ type: "seek_multimedia", seconds: 31 }, context), null);
  assert.equal(validateAssistantProposal({ type: "control_multimedia", action: "next" }, {
    multimedia: { ...context.multimedia, mode: "radio" },
  }), null);
});

test("rejects malformed or oversized saved conversations", () => {
  const storage = {
    getItem: () => JSON.stringify([
      { role: "user", text: "hola" },
      { role: "system", text: "no" },
      { role: "assistant", text: "x".repeat(5_000) },
    ]),
  };
  const messages = readSavedAssistantMessages(storage, "chat");
  assert.equal(messages.length, 2);
  assert.equal(messages[1].text.length, 4_000);
});
