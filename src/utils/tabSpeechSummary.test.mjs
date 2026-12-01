import assert from "node:assert/strict";
import test from "node:test";
import { createTabSpeechSummary } from "./tabSpeechSummary.js";

test("navigation reading distinguishes simulated routes and includes next steps", () => {
  const summary = createTabSpeechSummary("Navegación", {
    navigation: {
      location: "19.4, -99.1",
      destination: "Centro · Ciudad",
      routeSource: "simulated",
      distanceKm: 12.5,
      durationMin: 24,
      nextInstruction: "Sigue el recorrido local",
      upcomingSteps: [{ instruction: "Gira a la derecha", distance: "300 m" }],
    },
  });

  assert.match(summary, /ruta es simulada/);
  assert.match(summary, /12\.5 kilómetros/);
  assert.match(summary, /Gira a la derecha, 300 m/);
});

test("navigation reading does not present unavailable route data as calculated", () => {
  const summary = createTabSpeechSummary("Navegación", {
    navigation: { routeSource: "none", distanceKm: 12, durationMin: 24 },
  });

  assert.match(summary, /No hay una ruta calculada/);
  assert.doesNotMatch(summary, /12 kilómetros/);
});

test("home reading states when weather is simulated or unavailable", () => {
  const simulated = createTabSpeechSummary("Inicio", {
    home: {
      speedKmh: 0,
      speedSource: "velocidad de demostración",
      batteryPercent: 78,
      autonomyKm: 19.5,
      distanceKm: 0,
      weather: {
        location: "Local",
        current: {
          temp: 24,
          humidity: 56,
          windKmh: 12,
          uvi: 3,
          weather: [{ description: "Despejado" }],
        },
      },
      weatherIsSimulated: true,
    },
  });
  const unavailable = createTabSpeechSummary("Inicio", {
    home: { weather: null, weatherStatus: "Esperando ubicación" },
  });

  assert.match(simulated, /demostración local/);
  assert.match(unavailable, /No hay datos actuales del clima/);
});

test("maintenance reading includes task names, categories, due dates, and statuses", () => {
  const summary = createTabSpeechSummary("Mantenimiento", {
    tasks: [{
      title: "Revisar neumáticos",
      category: "Vehículo",
      due: "Hoy",
      status: "todo",
    }],
  });

  assert.match(summary, /Revisar neumáticos/);
  assert.match(summary, /categoría Vehículo, fecha Hoy, pendiente/);
});

test("every application tab has a readable summary", () => {
  const tabs = ["Inicio", "Navegación", "Multimedia", "Historial de consumo", "Vehículo", "Mantenimiento", "AUTODASH AI"];
  for (const tab of tabs) {
    assert.ok(createTabSpeechSummary(tab, {}).length > 0, `${tab} should have a summary`);
  }
});
