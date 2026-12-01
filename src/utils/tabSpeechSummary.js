function formatNumber(value, digits = 1) {
  return Number.isFinite(value) ? value.toFixed(digits) : null;
}

function describeWeather(weather, status, simulated) {
  if (!weather?.current) {
    return `No hay datos actuales del clima.${status ? ` Estado: ${status}.` : ""}`;
  }

  const current = weather.current;
  const details = [
    Number.isFinite(current.temp) ? `${Math.round(current.temp)} grados Celsius` : null,
    current.weather?.[0]?.description || null,
    Number.isFinite(current.humidity) ? `humedad ${Math.round(current.humidity)} por ciento` : null,
    Number.isFinite(current.windKmh) ? `viento ${formatNumber(current.windKmh)} kilómetros por hora` : null,
    Number.isFinite(current.uvi) ? `índice UV ${formatNumber(current.uvi)}` : null,
  ].filter(Boolean);

  return [
    `Clima${weather.location ? ` en ${weather.location}` : ""}.`,
    details.join(", ") || "Hay datos meteorológicos disponibles.",
    simulated ? "Son datos de demostración local, no condiciones observadas." : "",
  ].filter(Boolean).join(" ");
}

export function createTabSpeechSummary(activeTab, data) {
  switch (activeTab) {
    case "Inicio": {
      const { home = {} } = data;
      return [
        `Inicio. Velocidad ${home.speedKmh ?? "no disponible"} kilómetros por hora, ${home.speedSource || "sin fuente indicada"}.`,
        `Batería estimada ${home.batteryPercent ?? "no disponible"} por ciento. Autonomía estimada ${formatNumber(home.autonomyKm) ?? "no disponible"} kilómetros.`,
        `Recorrido ${formatNumber(home.distanceKm, 2) ?? "no disponible"} kilómetros.`,
        describeWeather(home.weather, home.weatherStatus, home.weatherIsSimulated),
      ].join(" ");
    }
    case "Navegación": {
      const { navigation = {} } = data;
      const details = [
        navigation.location ? `Ubicación actual ${navigation.location}.` : "Ubicación actual no disponible.",
        navigation.destination ? `Destino seleccionado: ${navigation.destination}.` : "No hay destino seleccionado.",
      ];

      if (navigation.routeSource !== "real" && navigation.routeSource !== "simulated") {
        details.push("No hay una ruta calculada.");
      } else {
        details.push(
          navigation.routeSource === "simulated"
            ? "La ruta es simulada; distancia, tiempo e instrucciones son estimaciones."
            : "La ruta se calculó con el servicio de navegación."
        );
        if (Number.isFinite(navigation.distanceKm)) details.push(`Distancia ${formatNumber(navigation.distanceKm)} kilómetros.`);
        if (Number.isFinite(navigation.durationMin)) details.push(`Duración estimada ${Math.round(navigation.durationMin)} minutos.`);
        if (Number.isFinite(navigation.recommendedSpeed)) details.push(`Velocidad recomendada ${navigation.recommendedSpeed} kilómetros por hora.`);
        if (navigation.nextInstruction) details.push(`Siguiente instrucción: ${navigation.nextInstruction}.`);
        for (const step of navigation.upcomingSteps || []) {
          details.push(`${step.instruction}${step.distance ? `, ${step.distance}` : ""}.`);
        }
      }

      return `Navegación. ${details.join(" ")}`;
    }
    case "Multimedia":
      return `Multimedia. ${data.multimediaSummary || "Deezer y Radio Browser están disponibles para buscar música y emisoras."}`;
    case "Historial de consumo": {
      const { history = {} } = data;
      const periodName = history.period === "month" ? "mes" : "semana";
      const energy = (history.chartValues || []).map((value, index) =>
        `${history.chartLabels?.[index] || `registro ${index + 1}`}: ${value} kilovatios hora`
      );
      return [
        `Historial de consumo del período ${periodName}.`,
        `Consumo total ${history.totalKwh ?? "no disponible"} kilovatios hora.`,
        `Promedio ${history.averageKwhPer100Km ?? "no disponible"} kilovatios hora por cada cien kilómetros.`,
        `Autonomía estimada ${formatNumber(history.autonomyKm, 0) ?? "no disponible"} kilómetros con una batería estimada al ${history.batteryPercent ?? "no disponible"} por ciento.`,
        `Recorrido mostrado ${history.distanceKm ?? "no disponible"} kilómetros en ${history.tripCount ?? "un número no disponible"} viajes.`,
        energy.length ? `Consumo por período: ${energy.join("; ")}.` : "",
        "El tablero presenta estas cifras como datos del historial de la interfaz.",
      ].filter(Boolean).join(" ");
    }
    case "Vehículo":
      return "Vehículo. El panel muestra estado del sistema óptimo, presión total de llantas de noventa y ocho por ciento, batería con vida útil estimada de noventa y dos por ciento y dos mil ochocientos cuarenta ciclos estimados restantes, panel solar al ochenta y seis por ciento con trescientos doce watts y cuatro módulos, temperatura de batería de veintiocho grados y autonomía solar estimada de cuarenta y un kilómetros. Son datos mostrados por la interfaz; no confirman sensores físicos del vehículo.";
    case "Mantenimiento": {
      const tasks = data.tasks || [];
      if (!tasks.length) return "Mantenimiento. No hay tareas registradas.";
      const statusNames = { todo: "pendiente", doing: "en proceso", done: "completada" };
      const taskDescriptions = tasks.map((task) =>
        `${task.title}, categoría ${task.category}, fecha ${task.due}, ${statusNames[task.status] || "estado desconocido"}`
      );
      return `Mantenimiento. ${tasks.length} tareas registradas. ${taskDescriptions.join(". ")}.`;
    }
    case "AUTODASH AI":
      return `AutoDash AI. ${data.assistantSummary || "La conversación del asistente está lista para consultarse."}`;
    default:
      return `${activeTab || "AutoDash"}. No hay datos disponibles para leer en esta pestaña.`;
  }
}
