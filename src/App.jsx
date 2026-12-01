import { useEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, MapContainer, Polyline, TileLayer, useMap, useMapEvents } from "react-leaflet";
import { DigitalSpeedGauge } from "./components/DigitalSpeedGauge";
import { AutoDashAI } from "./components/AutoDashAI";
import { MultimediaPanel } from "./components/MultimediaPanel";
import { Vehicle3DViewer } from "./components/Vehicle3DViewer";
import { VoiceAssistant } from "./components/VoiceAssistant";
import "leaflet/dist/leaflet.css";
import {
  BatteryCharging,
  ArrowRight,
  ArrowLeft,
  Bot,
  CarFront,
  CloudSun,
  Gauge,
  Lightbulb,
  Leaf,
  LocateFixed,
  Map,
  MapPin,
  Minus,
  Palette,
  Plus,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserCircle2,
  Wifi,
  Wrench,
} from "lucide-react";

import "./App.css";
import { useVehicleGps } from "./hooks/useVehicleGps";
import { adjustBatteryValue, batteryFromDistance, clampBattery } from "./utils/battery";
import { createTabSpeechSummary } from "./utils/tabSpeechSummary";

// Consumo de referencia: una carga completa permite recorrer 25 km.
const KM_PER_FULL_BATTERY = 25;

const BACKGROUND_COLOR_PRESETS = [
  "#dfe7ee",
  "#d9e5df",
  "#dce4f0",
  "#e5dfed",
  "#eadfd2",
  "#e6e0c7",
  "#cfe2e1",
  "#d7d9df",
];

// Presenta valores decimales y evita mostrar datos inválidos en pantalla.
function formatNumber(value, digits = 1) {
  return Number.isFinite(value) ? value.toFixed(digits) : "--";
}

// Unifica el formato de las respuestas meteorológicas de distintos servicios.
function normalizeWeatherResponse(data) {
  if (!data) return null;

  if (data.current) {
    return data;
  }

  const weatherDescription = data.weather?.[0]?.description || "Clima";
  const weatherIcon = data.weather?.[0]?.icon || "01d";

  return {
    timezone: data.name || "Ubicación actual",
    current: {
      temp: data.main?.temp ?? 0,
      humidity: data.main?.humidity ?? 0,
      wind_speed: data.wind?.speed ?? 0,
      uvi: data.uvi ?? null,
      weather: [{
        description: weatherDescription,
        icon: weatherIcon,
      }],
    },
  };
}

// Calcula el contraste del texto según el brillo del fondo elegido.
function getContrastColors(hexColor) {
  const hex = hexColor.replace("#", "");
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  const luminance = (red * 299 + green * 587 + blue * 114) / 1000;

  return luminance > 155
    ? { strong: "#10202b", muted: "#38505e" }
    : { strong: "#ffffff", muted: "#d5ecf5" };
}

// Elige el color de acento del arco del velocímetro según el fondo.
function getGaugeAccent(hexColor) {
  const hex = hexColor.replace("#", "");
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  const luminance = (red * 299 + green * 587 + blue * 114) / 1000;

  return luminance > 155 ? "#167c78" : "#7acbb3";
}

function haversineKm(pointA, pointB) {
  const toRad = (value) => (value * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(pointB[0] - pointA[0]);
  const dLng = toRad(pointB[1] - pointA[1]);
  const lat1 = toRad(pointA[0]);
  const lat2 = toRad(pointB[0]);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.sin(dLng / 2) * Math.sin(dLng / 2) * Math.cos(lat1) * Math.cos(lat2);

  return 2 * earthRadiusKm * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function buildOfflineRoute(origin, destination) {
  const points = [];
  const totalSegments = 18;

  for (let index = 0; index <= totalSegments; index += 1) {
    const progress = index / totalSegments;
    const curvedLat = origin.lat + (destination.lat - origin.lat) * progress;
    const curvedLng = origin.lng + (destination.lng - origin.lng) * progress;
    const driftLat = Math.sin(progress * Math.PI * 2.2 + 0.4) * 0.18;
    const driftLng = Math.cos(progress * Math.PI * 2.6 + 0.8) * 0.16;

    points.push([curvedLat + driftLat, curvedLng + driftLng]);
  }

  return points;
}

const CONSUMPTION_HISTORY = {
  week: {
    labels: ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"],
    values: [4.8, 5.3, 4.6, 6.1, 5.5, 4.9, 3.6],
  },
  month: {
    labels: ["Sem 1", "Sem 2", "Sem 3", "Sem 4"],
    values: [31.8, 28.4, 33.2, 26.9],
  },
};

const DEFAULT_KANBAN_TASKS = [
  { id: "service-1", title: "Revisar presión de neumáticos", category: "Vehículo", due: "Hoy", status: "todo" },
  { id: "service-2", title: "Programar cambio de frenos", category: "Vehículo", due: "15 nov", status: "todo" },
  { id: "daily-1", title: "Preparar ruta de la próxima semana", category: "Personal", due: "Hoy", status: "doing" },
  { id: "service-3", title: "Actualizar registro de mantenimiento", category: "Vehículo", due: "Completado ayer", status: "done" },
];

const KANBAN_COLUMNS = [
  { id: "todo", title: "Pendientes", color: "#7e91a4" },
  { id: "doing", title: "En proceso", color: "#4aa8d8" },
  { id: "done", title: "Completadas", color: "#58c69b" },
];

function MapCenterController({ center }) {
  const map = useMap();
  const [latitude, longitude] = center;

  useEffect(() => {
    map.panTo([latitude, longitude], { animate: true, duration: 0.6 });
  }, [latitude, longitude, map]);

  return null;
}

function MapDestinationPicker({ onDestinationSelect }) {
  useMapEvents({
    click(event) {
      if (event.originalEvent.target.closest?.(".leaflet-control")) {
        return;
      }

      onDestinationSelect({
        lat: event.latlng.lat,
        lng: event.latlng.lng,
      });
    },
  });

  return null;
}

function MapControls({ userLocation }) {
  const map = useMap();

  return (
    <div className="map-controls leaflet-control">
      <button
        className="map-control-button"
        type="button"
        aria-label="Acercar mapa"
        title="Acercar"
        onClick={(event) => {
          event.stopPropagation();
          map.zoomIn();
        }}
      >
        <Plus size={19} />
      </button>
      <button
        className="map-control-button"
        type="button"
        aria-label="Alejar mapa"
        title="Alejar"
        onClick={(event) => {
          event.stopPropagation();
          map.zoomOut();
        }}
      >
        <Minus size={19} />
      </button>
      <button
        className="map-control-button map-control-home"
        type="button"
        aria-label="Volver al lugar de origen"
        title={userLocation ? "Volver al origen" : "Ubicación GPS no disponible"}
        disabled={!userLocation}
        onClick={(event) => {
          event.stopPropagation();
          if (userLocation) {
            map.flyTo([userLocation.lat, userLocation.lon], map.getZoom(), { duration: 0.8 });
          }
        }}
      >
        <LocateFixed size={18} />
      </button>
    </div>
  );
}

function describeStep(step) {
  const maneuver = step?.maneuver;
  const name = step?.name || "ruta principal";

  if (!maneuver) {
    return `Sigue por ${name}`;
  }

  const instructions = {
    turn: "Gira",
    depart: "Inicia",
    arrive: "Llegas a tu destino",
    merge: "Fusiona",
    onramp: "Entra a la autopista",
    offramp: "Sale de la autopista",
    fork: "Toma la bifurcación",
    roundabout: "Entra al rotonda",
    continue: "Continúa",
    "new name": "Sigue",
  };

  const modifier = maneuver.modifier || "straight";
  const direction = {
    straight: "recto",
    left: "a la izquierda",
    right: "a la derecha",
    ut: "hacia arriba",
    slight_left: "ligeramente a la izquierda",
    slight_right: "ligeramente a la derecha",
    sharp_left: "bruscamente a la izquierda",
    sharp_right: "bruscamente a la derecha",
  }[modifier] || "recto";

  const label = instructions[maneuver.type] || "Sigue";

  if (maneuver.type === "arrive") {
    return `Llegaste a ${name}`;
  }

  return `${label} ${direction} por ${name}`;
}

const MAP_TILES = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const NAVIGATION_DESTINATIONS = [
  { id: "texcal", name: "Texcal", city: "Zona industrial", lat: 19.4093, lng: -99.1622 },
  { id: "centro", name: "Centro Histórico", city: "Ciudad de México", lat: 19.4326, lng: -99.1332 },
  { id: "campus", name: "Campus Tec", city: "Monterrey", lat: 25.6516, lng: -100.2895 },
];

function LeafletNavigationMap({ userLocation, selectedDestination, navigationDestinations, onRouteUpdate, onDestinationSelect }) {
  const [routeLine, setRouteLine] = useState([]);

  useEffect(() => {
    const destination = navigationDestinations.find((item) => item.id === selectedDestination);

    if (!userLocation || !destination) {
      setRouteLine([]);
      onRouteUpdate({
        distanceKm: 0,
        durationMin: 0,
        source: "none",
        recommendedSpeed: 0,
        nextInstruction: destination
          ? "Esperando ubicación actual..."
          : "Selecciona un destino para calcular la ruta",
        upcomingSteps: [],
      });
      return;
    }

    const routeUrl = `https://router.project-osrm.org/route/v1/driving/${userLocation.lon},${userLocation.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson&steps=true`;

    fetch(routeUrl)
      .then((response) => response.json())
      .then((data) => {
        const route = data.routes?.[0];

        if (!route) {
          throw new Error("Sin ruta disponible");
        }

        const points = route.geometry?.coordinates?.map(([lng, lat]) => [lat, lng]) || [];
        const distanceKm = route.distance / 1000;
        const durationMin = route.duration / 60;
        const avgSpeed = distanceKm > 0 && durationMin > 0 ? distanceKm / (durationMin / 60) : 0;
        const steps = route.legs?.[0]?.steps || [];
        const upcomingSteps = steps.slice(0, 3).map((step) => ({
          instruction: describeStep(step),
          distance: step.distance ? `${Math.round(step.distance)} m` : "",
        }));

        setRouteLine(points);
        onRouteUpdate({
          distanceKm,
          durationMin,
          source: "real",
          recommendedSpeed: Math.max(20, Math.min(90, Math.round(avgSpeed * 0.9))),
          nextInstruction: upcomingSteps[0]?.instruction || "Sigue la ruta hacia tu destino",
          upcomingSteps,
        });
      })
      .catch(() => {
        const fallbackPoints = buildOfflineRoute(
          { lat: userLocation.lat, lng: userLocation.lon },
          { lat: destination.lat, lng: destination.lng }
        );
        const fallbackDistanceKm = fallbackPoints.slice(1).reduce((total, point, index) => {
          const previous = fallbackPoints[index];
          return total + haversineKm(previous, point);
        }, 0);
        const fallbackDurationMin = Math.max(10, fallbackDistanceKm / 38 * 60);

        setRouteLine(fallbackPoints);
        onRouteUpdate({
          distanceKm: fallbackDistanceKm,
          durationMin: fallbackDurationMin,
          source: "simulated",
          recommendedSpeed: 58,
          nextInstruction: "Ruta local simulada: sigue el recorrido recomendado.",
          upcomingSteps: [
            { instruction: "Inicia el recorrido desde tu ubicación actual", distance: "0 m" },
            { instruction: "Mantén velocidad constante y sigue la ruta", distance: `${Math.round(fallbackDistanceKm * 0.5)} km` },
            { instruction: `Llegas a ${destination.name}`, distance: `${Math.round(fallbackDistanceKm)} km` },
          ],
        });
      });
  }, [navigationDestinations, onRouteUpdate, selectedDestination, userLocation]);

  const destination = navigationDestinations.find((item) => item.id === selectedDestination);
  const hasExternalMapTiles = typeof navigator !== "undefined" ? navigator.onLine : true;

  return (
    <MapContainer
      center={userLocation ? [userLocation.lat, userLocation.lon] : [19.4326, -99.1332]}
      zoom={13}
      minZoom={6}
      maxZoom={18}
      scrollWheelZoom
      zoomControl={false}
      className={`navigation-map ${hasExternalMapTiles ? "" : "navigation-map-offline"}`}
    >
      {hasExternalMapTiles && (
        <TileLayer
          attribution="&copy; OpenStreetMap contributors"
          url={MAP_TILES}
        />
      )}

      {userLocation && (
        <CircleMarker
          center={[userLocation.lat, userLocation.lon]}
          radius={10}
          pathOptions={{ color: "#7dd3fc", fillColor: "#38bdf8", fillOpacity: 0.95, weight: 3 }}
        />
      )}

      {destination && (
        <CircleMarker
          center={[destination.lat, destination.lng]}
          radius={12}
          pathOptions={{ color: "#fef3c7", fillColor: "#fbbf24", fillOpacity: 1, weight: 3 }}
          eventHandlers={{
            click: () => onRouteUpdate({ nextInstruction: `Destino seleccionado: ${destination.name}` }),
          }}
        />
      )}

      {routeLine.length > 0 && (
        <Polyline
          positions={routeLine}
          pathOptions={{ color: "#22d3ee", weight: 7, opacity: 0.92, lineCap: "round", lineJoin: "round" }}
        />
      )}

      <MapDestinationPicker onDestinationSelect={onDestinationSelect} />
      <MapControls userLocation={userLocation} />

      <MapCenterController
        center={userLocation
          ? [userLocation.lat, userLocation.lon]
          : destination
            ? [destination.lat, destination.lng]
            : [19.4326, -99.1332]}
      />
    </MapContainer>
  );
}

function NavigationMap({ userLocation, selectedDestination, navigationDestinations, onRouteUpdate, onDestinationSelect }) {
  return (
    <LeafletNavigationMap
      userLocation={userLocation}
      selectedDestination={selectedDestination}
      navigationDestinations={navigationDestinations}
      onRouteUpdate={onRouteUpdate}
      onDestinationSelect={onDestinationSelect}
    />
  );
}

function App() {
  const [showWelcome, setShowWelcome] = useState(true);
  const [welcomeStage, setWelcomeStage] = useState("brand");

  useEffect(() => {
    if (!showWelcome) return undefined;

    const transitionDelay = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 1800
      : 4200;
    const timer = window.setTimeout(() => setWelcomeStage("safety"), transitionDelay);

    return () => window.clearTimeout(timer);
  }, [showWelcome]);

  // Datos interactivos para la demostración y el control manual de batería.
  const [demoSpeed, setDemoSpeed] = useState(0);
  const [selectedGear, setSelectedGear] = useState("P");
  const [manualBattery, setManualBattery] = useState(78);
  const [manualBatteryInput, setManualBatteryInput] = useState("78");

  // Preferencias visuales y reloj que aparecen en la cabecera.
  const [theme, setTheme] = useState("midnight");
  const [backgroundColor, setBackgroundColor] = useState(
    () => localStorage.getItem("autodash-background") || "#dfe7ee"
  );
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const colorPickerRef = useRef(null);
  const [now, setNow] = useState(new Date());
  const [consumptionPeriod, setConsumptionPeriod] = useState("week");
  const [kanbanTasks, setKanbanTasks] = useState(() => {
    try {
      const storedTasks = JSON.parse(localStorage.getItem("autodash-kanban-tasks"));
      return Array.isArray(storedTasks) ? storedTasks : DEFAULT_KANBAN_TASKS;
    } catch {
      return DEFAULT_KANBAN_TASKS;
    }
  });
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskCategory, setNewTaskCategory] = useState("Vehículo");
  const [newTaskDue, setNewTaskDue] = useState("Hoy");
  const [draggedTaskId, setDraggedTaskId] = useState(null);
  const [multimediaState, setMultimediaState] = useState({
    available: false,
    mode: "music",
    selected: false,
    selected_title: null,
    selected_artist: null,
    playing: false,
    volume: 0.75,
    position_seconds: 0,
    tracks_available: 0,
    stations_available: 0,
  });
  const [multimediaSpeechSummary, setMultimediaSpeechSummary] = useState("");
  const [assistantSpeechSummary, setAssistantSpeechSummary] = useState("");
  const multimediaPanelRef = useRef(null);

  useEffect(() => {
    localStorage.setItem("autodash-kanban-tasks", JSON.stringify(kanbanTasks));
  }, [kanbanTasks]);

  // Estado del clima, su mensaje de carga y posibles errores de consulta.
  const [weather, setWeather] = useState(null);
  const [weatherStatus, setWeatherStatus] =
    useState("Esperando ubicación...");

  const [weatherError, setWeatherError] = useState("");
  const [activeNav, setActiveNav] = useState("Inicio");
  const [multimediaVisited, setMultimediaVisited] = useState(activeNav === "Multimedia");

  const navItems = [
    { id: "inicio", label: "Inicio", icon: Gauge },
    { id: "navegacion", label: "Navegación", icon: MapPin },
    { id: "multimedia", label: "Multimedia", icon: SlidersHorizontal },
    { id: "historial", label: "Historial de consumo", icon: Settings },
    { id: "vehiculo", label: "Vehículo", icon: CarFront },
    { id: "mantenimiento", label: "Mantenimiento", icon: Wrench },
    { id: "autodash-ai", label: "AUTODASH AI", icon: Bot },
  ];

  const [selectedDestination, setSelectedDestination] = useState(null);
  const [mapDestination, setMapDestination] = useState(null);
  const navigationDestinations = useMemo(
    () => mapDestination ? [...NAVIGATION_DESTINATIONS, mapDestination] : NAVIGATION_DESTINATIONS,
    [mapDestination]
  );
  const selectedDestinationInfo = navigationDestinations.find(
    (item) => item.id === selectedDestination
  );
  const [userLocation, setUserLocation] = useState(null);
  const [locationError, setLocationError] = useState("");
  const [routeLine, setRouteLine] = useState([]);
  const [routeInfo, setRouteInfo] = useState({
    distanceKm: 0,
    durationMin: 0,
    source: "none",
    recommendedSpeed: 0,
    nextInstruction: "Selecciona un destino para iniciar",
    upcomingSteps: [],
  });

  // El hook GPS entrega velocidad, ubicación, distancia y acciones de rastreo.
  const gps = useVehicleGps();

  // Actualiza el reloj de la cabecera cada minuto y libera el temporizador al salir.
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 60000);

    return () => clearInterval(timer);
  }, []);

  const formattedTime = new Intl.DateTimeFormat("es-ES", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);

  const formattedDate = new Intl.DateTimeFormat("es-ES", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(now);

  // La batería restante descuenta el consumo según el recorrido GPS.
  const battery = useMemo(() => {
    return batteryFromDistance(manualBattery, gps.distanceKm, KM_PER_FULL_BATTERY);
  }, [manualBattery, gps.distanceKm]);

  const estimatedAutonomyKm = useMemo(
    () => clampBattery((battery / 100) * 25),
    [battery]
  );

  const batteryPercent = Math.round(battery);
  const estimatedRouteBatteryPercent = routeInfo.distanceKm > 0
    ? (routeInfo.distanceKm / KM_PER_FULL_BATTERY) * 100
    : null;

  // Con GPS activo se usa la velocidad real; detenido, la del control de demostración.
  const speedValue = gps.tracking
    ? Number.isFinite(gps.speedKmh)
      ? Math.max(0, Math.min(120, gps.speedKmh))
      : 0
    : demoSpeed;

  const speedColor = getGaugeAccent(backgroundColor);
  const currentTabSpeechText = createTabSpeechSummary(activeNav, {
    home: {
      speedKmh: Math.round(speedValue),
      speedSource: gps.tracking ? "medida por GPS" : "velocidad de demostración",
      batteryPercent,
      autonomyKm: estimatedAutonomyKm,
      distanceKm: gps.distanceKm,
      weather: weather
        ? {
            location: weather.timezone,
            current: {
              temp: weather.current.temp,
              humidity: weather.current.humidity,
              windKmh: Number.isFinite(weather.current.wind_speed)
                ? weather.current.wind_speed * 3.6
                : null,
              uvi: weather.current.uvi,
              weather: weather.current.weather,
            },
          }
        : null,
      weatherStatus,
      weatherIsSimulated: weatherStatus === "Modo local",
    },
    navigation: {
      location: userLocation
        ? `${userLocation.lat.toFixed(5)}, ${userLocation.lon.toFixed(5)}`
        : locationError || null,
      destination: selectedDestinationInfo
        ? `${selectedDestinationInfo.name} · ${selectedDestinationInfo.city}`
        : null,
      routeSource: routeInfo.source,
      distanceKm: routeInfo.source !== "none" ? routeInfo.distanceKm : null,
      durationMin: routeInfo.source !== "none" ? routeInfo.durationMin : null,
      recommendedSpeed: routeInfo.source !== "none" ? routeInfo.recommendedSpeed : null,
      nextInstruction: routeInfo.source !== "none" ? routeInfo.nextInstruction : null,
      upcomingSteps: routeInfo.source !== "none" ? routeInfo.upcomingSteps : [],
    },
    multimediaSummary: multimediaSpeechSummary,
    history: {
      period: consumptionPeriod,
      totalKwh: consumptionPeriod === "week" ? "34.8" : "120.3",
      averageKwhPer100Km: consumptionPeriod === "week" ? "5.9" : "5.7",
      autonomyKm: estimatedAutonomyKm,
      batteryPercent,
      distanceKm: consumptionPeriod === "week" ? "589" : "2,108",
      tripCount: 5,
      chartLabels: CONSUMPTION_HISTORY[consumptionPeriod].labels,
      chartValues: CONSUMPTION_HISTORY[consumptionPeriod].values,
    },
    tasks: kanbanTasks,
    assistantSummary: assistantSpeechSummary,
  });

  // Aplica el tema seleccionado a los estilos globales de la página.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Guarda el fondo elegido y actualiza colores de texto y velocímetro.
  useEffect(() => {
    document.documentElement.style.setProperty("--app-bg", backgroundColor);
    localStorage.setItem("autodash-background", backgroundColor);

    const contrastColors = getContrastColors(backgroundColor);
    const gaugeAccent = getGaugeAccent(backgroundColor);
    document.documentElement.style.setProperty(
      "--text-strong",
      contrastColors.strong
    );
    document.documentElement.style.setProperty(
      "--text-muted",
      contrastColors.muted
    );
    document.documentElement.style.setProperty(
      "--muted",
      contrastColors.muted
    );
    document.documentElement.style.setProperty(
      "--speed-arc-color",
      gaugeAccent
    );
    document.documentElement.style.setProperty(
      "--speed-arc-shadow",
      `${gaugeAccent}88`
    );
  }, [backgroundColor]);

  useEffect(() => {
    if (!colorPickerOpen) return undefined;

    const closeColorPicker = (event) => {
      if (!colorPickerRef.current?.contains(event.target)) {
        setColorPickerOpen(false);
      }
    };

    const closeOnEscape = (event) => {
      if (event.key === "Escape") setColorPickerOpen(false);
    };

    document.addEventListener("pointerdown", closeColorPicker);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeColorPicker);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [colorPickerOpen]);

  // Cada nueva posición GPS inicia una consulta meteorológica para esa ubicación.
  useEffect(() => {
    if (!gps.position) {
      setWeather(null);
      setWeatherStatus("Esperando ubicación...");
      setWeatherError("");
      return;
    }

    loadWeather(
      gps.position.latitude,
      gps.position.longitude
    );
  }, [gps.position]);

  // Consulta el clima y, si hace falta, obtiene el índice UV de otro servicio.
  async function loadWeather(lat, lon) {
    const key = import.meta.env.VITE_OPENWEATHER_API_KEY;

    if (!key) {
      const fallbackWeather = normalizeWeatherResponse({
        timezone: "Local",
        current: {
          temp: 24,
          humidity: 56,
          wind_speed: 12,
          uvi: 3,
          weather: [{ description: "Despejado", icon: "01d" }],
        },
      });

      setWeather(fallbackWeather);
      setWeatherStatus("Modo local");
      setWeatherError("Sin API externa: usando clima de demostración local.");
      return;
    }

    try {
      setWeatherStatus("Actualizando...");
      setWeatherError("");

      const endpoints = [
        `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&units=metric&lang=es&appid=${key}`,
        `https://api.openweathermap.org/data/3.0/onecall?lat=${lat}&lon=${lon}&exclude=minutely,hourly,daily,alerts&units=metric&lang=es&appid=${key}`,
      ];

      let data = null;

      for (const endpoint of endpoints) {
        const response = await fetch(endpoint);

        if (!response.ok) {
          continue;
        }

        data = await response.json();
        break;
      }

      if (!data) {
        throw new Error("No se pudo obtener la información del clima");
      }

      const normalizedWeather = normalizeWeatherResponse(data);

      if (!normalizedWeather) {
        throw new Error("La respuesta del clima no tiene el formato esperado");
      }

      if (!Number.isFinite(normalizedWeather.current.uvi)) {
        const uvUrl =
          `https://api.open-meteo.com/v1/forecast` +
          `?latitude=${lat}&longitude=${lon}` +
          `&current=uv_index&timezone=auto`;
        const uvResponse = await fetch(uvUrl);

        if (uvResponse.ok) {
          const uvData = await uvResponse.json();
          const uvIndex = uvData.current?.uv_index;

          normalizedWeather.current.uvi = Number.isFinite(uvIndex)
            ? uvIndex
            : null;
        }
      }

      setWeather(normalizedWeather);
      setWeatherStatus("Actualizado");
    } catch (error) {
      console.error(error);

      setWeather(null);

      setWeatherStatus("No disponible");

      setWeatherError(
        "No se pudo consultar el clima de tu ubicación, pero el GPS sigue activo."
      );
    }
  }

  useEffect(() => {
    if (!navigator.geolocation) {
      setLocationError("Este navegador no permite obtener la ubicación.");
      return undefined;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setLocationError("");
        setUserLocation({
          lat: position.coords.latitude,
          lon: position.coords.longitude,
        });
      },
      () => {
        setUserLocation(null);
        setLocationError("Permite el acceso a la ubicación para seguir el dispositivo.");
      },
      {
        enableHighAccuracy: true,
        timeout: 20000,
        maximumAge: 30000,
      }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  useEffect(() => {
    if (!userLocation) {
      setRouteLine([]);
      setRouteInfo({
        distanceKm: 0,
        durationMin: 0,
        source: "none",
        recommendedSpeed: 0,
        nextInstruction: "Selecciona un destino para iniciar",
        upcomingSteps: [],
      });
    }
  }, [userLocation]);

  // Confirma el porcentaje manual, lo limita entre 0 y 100 y reinicia el recorrido.
  function applyBattery() {
    const rawValue = manualBatteryInput.trim();

    if (rawValue === "") return;

    const value = Number(rawValue);

    if (!Number.isFinite(value)) return;

    const safeValue = clampBattery(value);

    setManualBattery(safeValue);
    setManualBatteryInput(String(safeValue));
    gps.resetDistance();
  }

  // Conserva el número que se está escribiendo sin aplicarlo todavía.
  function syncManualBattery(rawValue) {
    setManualBatteryInput(rawValue);
  }

  // Ajusta en pasos de 10 el valor pendiente del formulario de batería.
  function changeBattery(delta) {
    const activeValue = Number.isFinite(Number(manualBatteryInput))
      ? Number(manualBatteryInput)
      : manualBattery;

    const nextValue = adjustBatteryValue(activeValue, delta);

    setManualBatteryInput(String(nextValue));
  }

  function addKanbanTask(event) {
    event.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;

    setKanbanTasks((currentTasks) => [
      ...currentTasks,
      {
        id: `task-${Date.now()}`,
        title,
        category: newTaskCategory,
        due: newTaskDue.trim() || "Sin fecha",
        status: "todo",
      },
    ]);
    setNewTaskTitle("");
  }

  function moveKanbanTask(taskId, status) {
    setKanbanTasks((currentTasks) =>
      currentTasks.map((task) => task.id === taskId ? { ...task, status } : task)
    );
  }

  function deleteKanbanTask(taskId) {
    setKanbanTasks((currentTasks) => currentTasks.filter((task) => task.id !== taskId));
  }

  function createAssistantTask(task) {
    const categories = ["Vehículo", "Personal", "Hogar", "Trabajo"];
    if (
      typeof task?.title !== "string"
      || !task.title.trim()
      || task.title.trim().length > 120
      || !categories.includes(task.category)
      || typeof task.due !== "string"
      || !task.due.trim()
      || task.due.trim().length > 50
    ) return false;

    setKanbanTasks((currentTasks) => [
      ...currentTasks,
      {
        id: `ai-task-${Date.now()}`,
        title: task.title.trim(),
        category: task.category,
        due: task.due.trim(),
        status: "todo",
      },
    ]);
    return true;
  }

  function updateAssistantTaskStatus(taskId, status) {
    const statuses = KANBAN_COLUMNS.map((column) => column.id);
    if (!statuses.includes(status) || !kanbanTasks.some((task) => task.id === taskId)) return false;
    setKanbanTasks((currentTasks) =>
      currentTasks.map((task) => task.id === taskId ? { ...task, status } : task)
    );
    return true;
  }

  function navigateToTab(tab) {
    if (tab === "Multimedia") setMultimediaVisited(true);
    setActiveNav(tab);
  }

  function applyAssistantProposal(proposal) {
    if (proposal.type === "create_task") return createAssistantTask(proposal);
    if (proposal.type === "update_task_status") {
      return updateAssistantTaskStatus(proposal.task_id, proposal.status);
    }
    if (proposal.type === "delete_task") {
      if (!kanbanTasks.some((task) => task.id === proposal.task_id)) return false;
      deleteKanbanTask(proposal.task_id);
      return true;
    }
    if (proposal.type === "select_destination") {
      if (!navigationDestinations.some((item) => item.id === proposal.destination_id)) return false;
      setSelectedDestination(proposal.destination_id);
      navigateToTab("Navegación");
      return true;
    }
    if (proposal.type === "set_background") {
      if (typeof proposal.color !== "string" || !/^#[0-9a-f]{6}$/i.test(proposal.color)) return false;
      setBackgroundColor(proposal.color);
      return true;
    }
    if (proposal.type === "set_theme") {
      if (!["midnight", "light"].includes(proposal.theme) || proposal.theme === theme) return false;
      setTheme(proposal.theme);
      return true;
    }
    if (proposal.type === "set_demo_gear") {
      if (!["P", "R", "N", "D"].includes(proposal.gear)) return false;
      setSelectedGear(proposal.gear);
      navigateToTab("Inicio");
      return true;
    }
    if (proposal.type === "set_demo_speed") {
      if (
        gps.tracking
        || !Number.isInteger(proposal.speed_kmh)
        || proposal.speed_kmh < 0
        || proposal.speed_kmh > 120
      ) return false;
      setDemoSpeed(proposal.speed_kmh);
      navigateToTab("Inicio");
      return true;
    }
    if (proposal.type === "set_battery_percent") {
      if (!Number.isInteger(proposal.percent) || proposal.percent < 0 || proposal.percent > 100) {
        return false;
      }
      setManualBattery(proposal.percent);
      setManualBatteryInput(String(proposal.percent));
      gps.resetDistance();
      navigateToTab("Inicio");
      return true;
    }
    if (proposal.type === "set_gps_tracking") {
      if (proposal.enabled === gps.tracking) return false;
      if (proposal.enabled) gps.startTracking();
      else gps.stopTracking();
      navigateToTab("Inicio");
      return true;
    }
    if (proposal.type === "search_multimedia" || proposal.type === "play_multimedia") {
      if (!multimediaPanelRef.current) return false;
      setMultimediaVisited(true);
      multimediaPanelRef.current.runAssistantSearch({
        mode: proposal.mode,
        query: proposal.query,
        play: proposal.type === "play_multimedia",
      });
      navigateToTab("Multimedia");
      return true;
    }
    if (proposal.type === "control_multimedia") {
      if (!multimediaState.available || !multimediaState.selected) return false;
      if (proposal.action === "pause" && !multimediaState.playing) return false;
      if (proposal.action === "resume" && multimediaState.playing) return false;
      if (
        ["next", "previous"].includes(proposal.action)
        && (multimediaState.mode !== "music" || multimediaState.tracks_available < 2)
      ) return false;
      if (!multimediaPanelRef.current) return false;
      multimediaPanelRef.current.executeAssistantCommand({
        type: "control_multimedia",
        action: proposal.action,
        mode: multimediaState.mode,
      });
      navigateToTab("Multimedia");
      return true;
    }
    if (proposal.type === "set_multimedia_volume") {
      if (
        !multimediaState.available
        || !Number.isFinite(proposal.volume)
        || proposal.volume < 0
        || proposal.volume > 1
      ) return false;
      if (!multimediaPanelRef.current) return false;
      multimediaPanelRef.current.executeAssistantCommand({
        type: "set_multimedia_volume",
        volume: proposal.volume,
        mode: multimediaState.mode,
      });
      navigateToTab("Multimedia");
      return true;
    }
    if (proposal.type === "seek_multimedia") {
      if (
        !multimediaState.available
        || multimediaState.mode !== "music"
        || !multimediaState.selected
        || !Number.isInteger(proposal.seconds)
        || proposal.seconds < 0
        || proposal.seconds > 30
      ) return false;
      if (!multimediaPanelRef.current) return false;
      multimediaPanelRef.current.executeAssistantCommand({
        type: "seek_multimedia",
        seconds: proposal.seconds,
        mode: "music",
      });
      navigateToTab("Multimedia");
      return true;
    }
    return false;
  }

  function setAssistantMultimediaMode(mode) {
    if (!["music", "radio"].includes(mode) || !multimediaPanelRef.current) return;
    multimediaPanelRef.current.setAssistantMode(mode);
    navigateToTab("Multimedia");
  }

  function setAssistantHistoryPeriod(period) {
    if (!["week", "month"].includes(period)) return;
    setConsumptionPeriod(period);
    navigateToTab("Historial de consumo");
  }

  function handleMapDestinationSelect({ lat, lng }) {
    const coordinates = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    setMapDestination({
      id: "map",
      name: "Punto del mapa",
      city: coordinates,
      lat,
      lng,
    });
    setSelectedDestination("map");
  }

  if (showWelcome) {
    return (
      <main
        className={`welcome-screen ${welcomeStage === "safety" ? "welcome-screen-message" : ""}`}
        aria-label="Bienvenida a AutoDash"
      >
        <div className="welcome-glow welcome-glow-top" aria-hidden="true" />
        <div className="welcome-glow welcome-glow-bottom" aria-hidden="true" />
        <div className="welcome-grid" aria-hidden="true" />

        <section
          className="welcome-brand"
          aria-label="AutoDash"
          aria-hidden={welcomeStage === "safety"}
        >
          <div className="welcome-emblem">
            <span className="welcome-emblem-ring" aria-hidden="true" />
            <svg
              className="welcome-emblem-art"
              viewBox="0 0 112 112"
              fill="none"
              role="img"
              aria-label="AutoDash: automóvil protegido"
            >
              <path
                d="M56 8 94 23v27c0 25-15 43-38 54C33 93 18 75 18 50V23L56 8Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path
                d="m31 55 5-15a7 7 0 0 1 7-5h26a7 7 0 0 1 7 5l5 15 5 5v16h-9v-7H35v7h-9V60l5-5Z"
                fill="currentColor"
                fillOpacity=".12"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
              <path
                d="m39 53 4-11h26l4 11H39Z"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
              />
              <path d="M33 59h8m32 0h8M56 78v-7m0-7v-2" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
            <span className="welcome-emblem-spark welcome-emblem-spark-one" aria-hidden="true" />
            <span className="welcome-emblem-spark welcome-emblem-spark-two" aria-hidden="true" />
          </div>
          <p className="welcome-eyebrow">TU VIAJE, EN BUENAS MANOS</p>
          <h1 className="welcome-title">Auto<span>Dash</span></h1>
          <p className="welcome-subtitle">Conduce con confianza.</p>
        </section>

        <section
          className="welcome-safety"
          aria-label="Consejos de seguridad"
          aria-hidden={welcomeStage !== "safety"}
        >
          <div className="welcome-safety-icon"><ShieldCheck size={28} strokeWidth={1.8} /></div>
          <div>
            <p className="welcome-safety-label">UN RECORDATORIO ANTES DE SALIR</p>
            <h2>Tu seguridad va primero.</h2>
            <p className="welcome-safety-copy">
              La tecnología te acompaña, pero tu atención hace la diferencia. Sigue las normas de
              tránsito y adapta tu conducción a las condiciones del camino.
            </p>
            <ul className="welcome-safety-tips">
              <li>Respeta las señales y los límites de velocidad.</li>
              <li>Mantén una distancia segura y evita usar el celular al volante.</li>
              <li>Usa el cinturón y detente en un lugar seguro si necesitas descansar.</li>
            </ul>
            <p className="welcome-safety-signoff">Conduce con cuidado. Buen viaje.</p>
          </div>
        </section>

        <button
          className="welcome-continue"
          type="button"
          disabled={welcomeStage !== "safety"}
          tabIndex={welcomeStage === "safety" ? 0 : -1}
          aria-hidden={welcomeStage !== "safety"}
          onClick={() => setShowWelcome(false)}
        >
          Continuar <ArrowRight size={18} strokeWidth={2} />
        </button>
      </main>
    );
  }

  return (
    <div className="app-shell">

      {/* Menú lateral: identidad del proyecto, pestañas y mensaje de sostenibilidad. */}

      <aside className="sidebar glass">

        <div className="brand">
          <div className="brand-mark">
            <CarFront size={34} />
          </div>

          <div>
            <strong>AutoDash</strong>
            <strong>Web</strong>
          </div>
        </div>

        <nav className="nav-list">

          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={`nav-item ${activeNav === label ? "active" : ""}`}
              onClick={() => navigateToTab(label)}
            >
              <Icon size={23} />
              <span>{label}</span>
            </button>
          ))}

        </nav>

        <div className="sidebar-footer">
          <div className="sustainability">
            <Leaf size={34} />

            <span>
              Movilidad sustentable
              <br />
              para un mejor mañana
            </span>
          </div>
        </div>

      </aside>

      {/* Área principal que contiene la cabecera y el tablero de datos. */}

      <main className="main-area">

        {/* Cabecera: nombre del proyecto, hora, fecha, fondo y tema visual. */}

        <header className="topbar glass">

          <div className="vehicle-title">

            <div className="vehicle-icon">
              <CarFront size={29} />
            </div>

            <div>
              <h1>PAEC Programación</h1>

              <p>
                Equipo 1
                <span>•</span>
                The best
              </p>
            </div>

          </div>

          <div className="topbar-info">

            <span className="connection">
              <Wifi size={20} />
              GPS
            </span>
            <VoiceAssistant
              activeTab={activeNav}
              speechText={currentTabSpeechText}
            />
            {!gps.tracking && (
              <button
                className="gps-map-button"
                type="button"
                aria-label="Activar GPS"
                title="Activar GPS"
                onClick={gps.startTracking}
              >
                <Map size={18} aria-hidden="true" />
              </button>
            )}
            <button
              className="ai-tab-shortcut"
              type="button"
              aria-label="Abrir AutoDash AI"
              title="Abrir AutoDash AI"
              aria-pressed={activeNav === "AUTODASH AI"}
              onClick={() => navigateToTab("AUTODASH AI")}
            >
              <Bot size={20} aria-hidden="true" />
            </button>

            <div className="date-block">
              <span>{formattedTime}</span>
              <span>{formattedDate}</span>
            </div>

            <div className="color-picker-control" ref={colorPickerRef}>
              <button
                className="color-picker-trigger"
                type="button"
                title="Personalizar fondo"
                aria-label="Personalizar fondo"
                aria-expanded={colorPickerOpen}
                onClick={() => setColorPickerOpen((current) => !current)}
              >
                <Palette size={18} />
                <span
                  className="color-picker-current"
                  style={{ "--selected-color": backgroundColor }}
                  aria-hidden="true"
                />
              </button>

              {colorPickerOpen && (
                <div className="color-picker-panel" role="dialog" aria-label="Color de fondo">
                  <div className="color-picker-heading">
                    <div>
                      <strong>Fondo</strong>
                      <span>Elige el tono de la interfaz</span>
                    </div>
                    <span className="color-picker-code">{backgroundColor.toUpperCase()}</span>
                  </div>

                  <div className="color-presets" aria-label="Colores sugeridos">
                    {BACKGROUND_COLOR_PRESETS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`color-preset${backgroundColor.toLowerCase() === color ? " active" : ""}`}
                        style={{ "--preset-color": color }}
                        aria-label={`Usar color ${color}`}
                        aria-pressed={backgroundColor.toLowerCase() === color}
                        onClick={() => setBackgroundColor(color)}
                      />
                    ))}
                  </div>

                  <label className="custom-color-row">
                    <span
                      className="custom-color-preview"
                      style={{ "--selected-color": backgroundColor }}
                      aria-hidden="true"
                    />
                    <span>
                      <strong>Color personalizado</strong>
                      <small>Seleccionar otro tono</small>
                    </span>
                    <input
                      type="color"
                      value={backgroundColor}
                      aria-label="Color personalizado de fondo"
                      onChange={(event) => setBackgroundColor(event.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>

            <button
              className="theme-button"
              onClick={() =>
                setTheme((current) =>
                  current === "midnight"
                    ? "light"
                    : "midnight"
                )
              }
            >
              <UserCircle2 size={30} />
            </button>

          </div>

        </header>

        {activeNav === "Inicio" && (
          <>
            {/* Retícula principal: velocímetro a la izquierda y paneles a la derecha. */}
            <section className="dashboard-grid">

              {/* Velocímetro: muestra la velocidad GPS o la velocidad de demostración. */}

              <section className="card speed-card glass">

                <div className="card-heading">

                  <div className="heading-icon">
                    <Gauge size={23} />
                  </div>

                  <div>
                    <h2>Velocidad</h2>

                    <p>
                      {gps.tracking
                        ? "GPS activo"
                        : "GPS detenido"}
                    </p>
                  </div>

                </div>

                <div className="speed-controls">
                  <div className="speed-gear-selector" role="group" aria-label="Selector de marcha">
                    <span>MARCHA</span>
                    <div className="speed-gear-options">
                      {["P", "R", "N", "D"].map((gear) => (
                        <button
                          key={gear}
                          type="button"
                          className={selectedGear === gear ? "active" : ""}
                          aria-label={`Seleccionar marcha ${gear}`}
                          aria-pressed={selectedGear === gear}
                          onClick={() => setSelectedGear(gear)}
                        >
                          {gear}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="vehicle-indicators" role="group" aria-label="Indicadores visuales">
                    <span>DIRECCIONALES / LUCES</span>
                    <div className="vehicle-indicator-options">
                      <label className="vehicle-indicator-toggle signal-toggle">
                        <input type="checkbox" aria-label="Direccional izquierda (solo visual)" />
                        <span><ArrowLeft size={16} aria-hidden="true" /></span>
                      </label>
                      <label className="vehicle-indicator-toggle signal-toggle">
                        <input type="checkbox" aria-label="Direccional derecha (solo visual)" />
                        <span><ArrowRight size={16} aria-hidden="true" /></span>
                      </label>
                      <label className="vehicle-indicator-toggle light-toggle">
                        <input type="checkbox" aria-label="Luces (solo visual)" />
                        <span><Lightbulb size={16} aria-hidden="true" /></span>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="speedometer">
                  <DigitalSpeedGauge value={speedValue} max={120} accent={speedColor} />
                </div>

                {gps.tracking && (
                  <button
                    className="secondary-button"
                    onClick={gps.stopTracking}
                  >
                    Detener GPS
                  </button>
                )}

                {/* Este deslizador permite demostrar el velocímetro sin desplazarse. */}
                <div className="speed-demo-control">
                  <div className="speed-demo-label">
                    <label htmlFor="speed-demo-range">
                      {gps.tracking ? "Velocidad GPS" : "Velocidad de demostración"}
                    </label>
                    <strong>{Math.round(speedValue)} km/h</strong>
                  </div>
                  <input
                    id="speed-demo-range"
                    type="range"
                    min="0"
                    max="120"
                    step="1"
                    value={demoSpeed}
                    disabled={gps.tracking}
                    onChange={(event) => setDemoSpeed(Number(event.target.value))}
                    aria-label="Velocidad de demostración en kilómetros por hora"
                  />
                </div>

                {gps.error && (
                  <p className="error-text">
                    {gps.error}
                  </p>
                )}

              </section>

              {/* Columna derecha: indicadores de batería y condiciones del clima. */}

              <div className="right-column">

                {/* Batería: nivel actual, autonomía, recorrido y ajuste manual. */}

                <section className="card battery-card glass">

                  <div className="card-heading battery-heading">

                    <div className="heading-icon">
                      <BatteryCharging size={24} />
                    </div>

                    <div className="battery-title-wrap">
                      <h2>Batería</h2>

                      <p>
                        25 km por cada 100%
                      </p>
                    </div>

                    {/* Silueta de batería con relleno proporcional al porcentaje restante. */}
                    <div className="battery-status">
                      <div className="battery-meter" aria-label="Nivel de batería">
                        <div className="battery-shell">
                          <span
                            className="battery-fill-track"
                            style={{ width: `${batteryPercent}%` }}
                          >
                            <span className="battery-fill" />
                          </span>
                        </div>
                        <span className="battery-percent">{batteryPercent}%</span>
                      </div>
                    </div>

                  </div>

                  {/* Cifras calculadas de autonomía restante y distancia recorrida. */}
                  <div className="battery-details">

                    <div>
                      <span>
                        Autonomía estimada
                      </span>

                      <strong>
                        {formatNumber(estimatedAutonomyKm, 1)} km
                      </strong>
                    </div>

                    <div>
                      <span>
                        Recorrido
                      </span>

                      <strong>
                        {formatNumber(
                          gps.distanceKm,
                          2
                        )} km
                      </strong>
                    </div>

                  </div>

                  {/* Barra horizontal secundaria del porcentaje de batería. */}
                  <div className="progress-track">

                    <div
                      className="progress-value"
                      style={{
                        width: `${battery}%`
                      }}
                    />

                  </div>

                  {/* Formulario para fijar el nivel inicial y ajustar en pasos de 10%. */}
                  <div className="battery-manual">

                    <label>
                      Batería inicial (%)
                    </label>

                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        applyBattery();
                      }}
                    >

                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={manualBatteryInput}
                        onChange={(e) => syncManualBattery(e.target.value)}
                      />

                      <button
                        type="submit"
                      >
                        Aplicar
                      </button>

                    </form>

                    <div className="battery-actions">
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={() => changeBattery(-10)}
                      >
                        -10%
                      </button>

                      <button
                        type="button"
                        className="primary-button"
                        onClick={() => changeBattery(10)}
                      >
                        +10%
                      </button>
                    </div>

                  </div>

                </section>

                {/* Clima: temperatura, descripción, ubicación, humedad, viento e índice UV. */}

                <section className="card weather-card glass">

                  <div className="card-heading">

                    <div className="heading-icon">
                      {weather?.current?.weather?.[0]?.icon ? (
                        <img
                          src={
                            `https://openweathermap.org/img/wn/` +
                            `${weather.current.weather[0].icon}@2x.png`
                          }
                          alt=""
                        />
                      ) : (
                        <CloudSun size={24} />
                      )}
                    </div>

                    <div>
                      <h2>Clima</h2>

                      <p>
                        {weatherStatus}
                      </p>
                    </div>

                  </div>

                  {/* Con datos GPS se dibujan las mediciones; sin ellos aparecen guiones. */}
                  {weather ? (

                    <div className="weather-layout">

                      <div className="weather-main">

                        <div>
                          <strong>{Math.round(weather.current.temp)}°C</strong>

                          <div className="weather-description">
                            <span>
                              {weather.current.weather?.[0]?.description}
                            </span>
                          </div>

                          <small>
                            <MapPin size={14} />
                            {weather.timezone}
                          </small>
                        </div>

                      </div>

                      <div className="weather-side">
                        <div className="weather-stats" aria-label="Datos meteorológicos">
                          <div>
                            <span>Humedad</span>
                            <strong>{formatNumber(weather.current.humidity, 0)}%</strong>
                          </div>

                          <div>
                            <span>Viento</span>
                            <strong>{formatNumber(weather.current.wind_speed * 3.6, 1)} km/h</strong>
                          </div>

                          <div>
                            <span>UV</span>
                            <strong>{formatNumber(weather.current.uvi, 1)}</strong>
                          </div>
                        </div>

                      </div>

                    </div>

                  ) : (

                    <div className="weather-layout">

                      <div className="weather-empty">
                        <div className="weather-description">
                          <span>
                            Activa el GPS para consultar
                            el clima de tu ubicación.
                          </span>
                        </div>
                      </div>

                      <div className="weather-side">
                        <div className="weather-stats" aria-label="Datos meteorológicos">
                          <div>
                            <span>Humedad</span>
                            <strong>--%</strong>
                          </div>

                          <div>
                            <span>Viento</span>
                            <strong>-- km/h</strong>
                          </div>

                          <div>
                            <span>UV</span>
                            <strong>--</strong>
                          </div>
                        </div>
                      </div>

                    </div>

                  )}

                  {weatherError && (
                    <p className="error-text">
                      {weatherError}
                    </p>
                  )}

                </section>

              </div>

            </section>

            {/* Tres espacios visuales reservados para futuras funciones del tablero. */}

            <section className="future-shortcuts">

              <button
                type="button"
                className="placeholder glass shortcut-card"
                onClick={() => navigateToTab("Navegación")}
              >
                <div className="shortcut-icon">
                  <MapPin size={28} />
                </div>
                <div className="shortcut-content">
                  <strong>Navegación</strong>
                </div>
              </button>

              <button
                type="button"
                className="placeholder glass shortcut-card"
                onClick={() => navigateToTab("Multimedia")}
              >
                <div className="shortcut-icon">
                  <SlidersHorizontal size={28} />
                </div>
                <div className="shortcut-content">
                  <strong>Multimedia</strong>
                </div>
              </button>

              <button
                type="button"
                className="placeholder glass shortcut-card"
                onClick={() => navigateToTab("Historial de consumo")}
              >
                <div className="shortcut-icon">
                  <BatteryCharging size={28} />
                </div>
                <div className="shortcut-content">
                  <strong>Historial</strong>
                </div>
              </button>

            </section>
          </>
        )}
        <section
          className={`tab-view glass ${activeNav === "AUTODASH AI" ? "tab-view-ai" : ""}`}
          style={{ display: activeNav === "Inicio" ? "none" : undefined }}
        >
            {activeNav !== "AUTODASH AI" && (
              <div className="tab-view-header">
                <div className={`heading-icon ${activeNav === "Navegación" ? "navigation-icon-frame" : activeNav === "Multimedia" ? "multimedia-icon-frame" : ""}`}>
                  {activeNav === "Navegación" && <MapPin size={24} />}
                  {activeNav === "Multimedia" && <SlidersHorizontal size={24} />}
                  {activeNav === "Historial de consumo" && <BatteryCharging size={24} />}
                  {activeNav === "Vehículo" && <CarFront size={24} />}
                  {activeNav === "Mantenimiento" && <Wrench size={24} />}
                </div>
                <div>
                  <h2 className={activeNav === "Navegación" ? "navigation-title" : activeNav === "Multimedia" ? "multimedia-title" : ""}>{activeNav}</h2>
                  <p className={activeNav === "Navegación" ? "navigation-subtitle" : activeNav === "Multimedia" ? "multimedia-subtitle" : ""}>
                    {activeNav === "Navegación" && "Rutas, destino y seguimiento."}
                    {activeNav === "Multimedia" && "Audio, entretenimiento y preferencias."}
                    {activeNav === "Historial de consumo" && "Consumo energético y rendimiento del viaje."}
                    {activeNav === "Vehículo" && "Diagrama técnico y estado general del vehículo solar."}
                    {activeNav === "Mantenimiento" && "Estado del vehículo y tareas del servicio."}
                  </p>
                </div>
              </div>
            )}

            {activeNav === "Navegación" && (
              <div className="navigation-tab">
                <div className="navigation-layout">
                  <div className="navigation-panel">
                    <div className="location-card">
                      <div className="location-card-icon">
                        <MapPin size={20} />
                      </div>
                      <div className="location-card-copy">
                        <span>Lugar de origen</span>
                        <strong>
                          {userLocation
                            ? `${userLocation.lat.toFixed(4)}, ${userLocation.lon.toFixed(4)}`
                            : locationError || "Buscando ubicación actual..."}
                        </strong>
                      </div>
                    </div>

                    <div className="location-card">
                      <div className="location-card-icon">
                        <MapPin size={20} />
                      </div>
                      <div className="location-card-copy">
                        <span>Destino</span>
                        <strong>
                          {selectedDestinationInfo
                            ? `${selectedDestinationInfo.name} · ${selectedDestinationInfo.city}`
                            : "Sin destino seleccionado"}
                        </strong>
                      </div>
                    </div>

                    <div className="route-summary">
                      <div className="route-stat">
                        <span>Distancia</span>
                        <strong>{routeInfo.distanceKm ? `${routeInfo.distanceKm.toFixed(1)} km` : "--"}</strong>
                      </div>
                      <div className="route-stat">
                        <span>Tiempo</span>
                        <strong>{routeInfo.durationMin ? `${Math.round(routeInfo.durationMin)} min` : "--"}</strong>
                      </div>
                      <div className="route-stat">
                        <span>Vel. recomendada</span>
                        <strong>{routeInfo.recommendedSpeed ? `${routeInfo.recommendedSpeed} km/h` : "--"}</strong>
                      </div>
                      <div className="route-stat">
                        <span>Batería estimada</span>
                        <strong>
                          {estimatedRouteBatteryPercent !== null
                            ? `${formatNumber(estimatedRouteBatteryPercent, 1)}%`
                            : "--"}
                        </strong>
                      </div>
                    </div>

                  </div>

                  <div className="navigation-map-wrap">
                    <NavigationMap
                      userLocation={userLocation}
                      selectedDestination={selectedDestination}
                      navigationDestinations={navigationDestinations}
                      onRouteUpdate={setRouteInfo}
                      onDestinationSelect={handleMapDestinationSelect}
                    />
                  </div>
                </div>
              </div>
            )}

            <div style={{ display: activeNav === "Multimedia" ? "contents" : "none" }}>
              <MultimediaPanel
                ref={multimediaPanelRef}
                enabled={multimediaVisited}
                onAssistantState={setMultimediaState}
                onReadableSummary={setMultimediaSpeechSummary}
              />
            </div>

            {activeNav === "AUTODASH AI" && (
              <AutoDashAI
                context={{
                  current_tab: activeNav,
                  available_tabs: navItems.map(({ label }) => label),
                  history_period: consumptionPeriod,
                  theme,
                  background_options: BACKGROUND_COLOR_PRESETS,
                  navigation: {
                    location: userLocation
                      ? `${userLocation.lat.toFixed(5)}, ${userLocation.lon.toFixed(5)}`
                      : null,
                    destination: selectedDestinationInfo
                      ? `${selectedDestinationInfo.name} · ${selectedDestinationInfo.city}`
                      : null,
                    distance_km: routeInfo.source !== "none" ? routeInfo.distanceKm : null,
                    duration_min: routeInfo.source !== "none" ? routeInfo.durationMin : null,
                    route_available: routeInfo.source !== "none" && routeInfo.distanceKm > 0,
                    route_source: routeInfo.source,
                    recommended_speed_kmh: routeInfo.source !== "none" ? routeInfo.recommendedSpeed : null,
                    next_instruction: routeInfo.source !== "none" ? routeInfo.nextInstruction : null,
                    upcoming_steps: routeInfo.source !== "none" ? routeInfo.upcomingSteps.slice(0, 3) : [],
                    destinations: navigationDestinations.map(({ id, name, city }) => ({
                      id,
                      name,
                      city,
                    })),
                  },
                  weather: {
                    available: Boolean(weather?.current),
                    source: weather
                      ? weatherStatus === "Modo local"
                        ? "simulated"
                        : "real"
                      : "none",
                    location: weather?.timezone || null,
                    temperature_c: Number.isFinite(weather?.current?.temp)
                      ? weather.current.temp
                      : null,
                    condition: weather?.current?.weather?.[0]?.description || null,
                    humidity_percent: Number.isFinite(weather?.current?.humidity)
                      ? weather.current.humidity
                      : null,
                    wind_kmh: Number.isFinite(weather?.current?.wind_speed)
                      ? weather.current.wind_speed * 3.6
                      : null,
                    uv_index: Number.isFinite(weather?.current?.uvi)
                      ? weather.current.uvi
                      : null,
                  },
                  history: {
                    period: consumptionPeriod,
                    total_kwh: consumptionPeriod === "week" ? 34.8 : 120.3,
                    average_kwh_per_100km: consumptionPeriod === "week" ? 5.9 : 5.7,
                    autonomy_km: estimatedAutonomyKm,
                    battery_percent: batteryPercent,
                    distance_km: consumptionPeriod === "week" ? 589 : 2108,
                    trip_count: 5,
                    chart_labels: CONSUMPTION_HISTORY[consumptionPeriod].labels,
                    chart_values: CONSUMPTION_HISTORY[consumptionPeriod].values,
                    source: "simulated",
                  },
                  maintenance: {
                    tasks: kanbanTasks.map(({ id, title, category, due, status }) => ({
                      id,
                      title,
                      category,
                      due,
                      status,
                    })),
                  },
                  multimedia: {
                    options: ["Búsqueda de música en Deezer", "Búsqueda de emisoras en Radio Browser"],
                    note: "Buscar requiere confirmación; reproducir requiere una propuesta play_multimedia confirmada por el usuario.",
                    available: multimediaState.available,
                    mode: multimediaState.mode,
                    selected: multimediaState.selected,
                    selected_title: multimediaState.selected_title,
                    selected_artist: multimediaState.selected_artist,
                    playing: multimediaState.playing,
                    volume: multimediaState.volume,
                    position_seconds: multimediaState.position_seconds,
                    tracks_available: multimediaState.tracks_available,
                    stations_available: multimediaState.stations_available,
                  },
                  battery: {
                    percent: batteryPercent,
                    source: gps.tracking
                      ? "Estimación de la interfaz a partir del nivel manual y la distancia GPS; sin sensor físico de batería."
                      : "Valor simulado/estimado a partir del nivel manual; sin conexión física al vehículo.",
                  },
                  vehicle: {
                    gps_tracking: gps.tracking,
                    gear: selectedGear,
                    demo_speed_kmh: Math.round(demoSpeed),
                    source: "simulated",
                    tire_pressure_percent: 98,
                    battery_life_percent: 92,
                    remaining_cycles_estimate: 2840,
                    solar_panel_percent: 86,
                    solar_output_w: 312,
                    solar_modules_ok: 4,
                    battery_temperature_c: 28,
                    solar_autonomy_km: 41,
                  },
                }}
                onApplyProposal={applyAssistantProposal}
                onNavigateTab={navigateToTab}
                onSetHistoryPeriod={setAssistantHistoryPeriod}
                onSetMultimediaMode={setAssistantMultimediaMode}
                onReadableSummary={setAssistantSpeechSummary}
              />
            )}

            {activeNav === "Historial de consumo" && (
              <div className="consumption-history">
                <div className="consumption-summary">
                  <div className="consumption-summary-card consumption-primary">
                    <span>Consumo total</span>
                    <strong>{consumptionPeriod === "week" ? "34.8" : "120.3"} <small>kWh</small></strong>
                    <em>12% menos que el período anterior</em>
                  </div>
                  <div className="consumption-summary-card">
                    <span>Promedio</span>
                    <strong>{consumptionPeriod === "week" ? "5.9" : "5.7"} <small>kWh/100 km</small></strong>
                    <em>Rendimiento eficiente</em>
                  </div>
                  <div className="consumption-summary-card">
                    <span>Autonomía estimada</span>
                    <strong>{estimatedAutonomyKm.toFixed(0)} <small>km</small></strong>
                    <em>Batería restante: {batteryPercent}%</em>
                  </div>
                  <div className="consumption-summary-card">
                    <span>Recorrido</span>
                    <strong>{consumptionPeriod === "week" ? "589" : "2,108"} <small>km</small></strong>
                    <em>5 viajes registrados</em>
                  </div>
                </div>

                <section className="consumption-chart-panel">
                  <div className="consumption-panel-heading">
                    <div>
                      <span className="consumption-eyebrow">EVOLUCIÓN DEL CONSUMO</span>
                      <h3>Historial de energía</h3>
                    </div>
                    <div className="consumption-period-switch" aria-label="Periodo del historial">
                      <button
                        type="button"
                        className={consumptionPeriod === "week" ? "active" : ""}
                        onClick={() => setConsumptionPeriod("week")}
                      >
                        Semana
                      </button>
                      <button
                        type="button"
                        className={consumptionPeriod === "month" ? "active" : ""}
                        onClick={() => setConsumptionPeriod("month")}
                      >
                        Mes
                      </button>
                    </div>
                  </div>

                  <div className="consumption-chart">
                    <div className="consumption-chart-scale" aria-hidden="true">
                      <span>{consumptionPeriod === "week" ? "6 kWh" : "35 kWh"}</span>
                      <span>{consumptionPeriod === "week" ? "4 kWh" : "24 kWh"}</span>
                      <span>{consumptionPeriod === "week" ? "2 kWh" : "12 kWh"}</span>
                      <span>0</span>
                    </div>
                    <div className="consumption-bars">
                      {CONSUMPTION_HISTORY[consumptionPeriod].values.map((value, index) => {
                        const maximum = consumptionPeriod === "week" ? 6 : 35;
                        return (
                          <div className="consumption-bar-column" key={CONSUMPTION_HISTORY[consumptionPeriod].labels[index]}>
                            <div className="consumption-bar-track" title={`${value} kWh`}>
                              <div
                                className="consumption-bar"
                                style={{ height: `${(value / maximum) * 100}%` }}
                              >
                                <span>{value} kWh</span>
                              </div>
                            </div>
                            <small>{CONSUMPTION_HISTORY[consumptionPeriod].labels[index]}</small>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>

                <div className="consumption-details">
                  <section className="consumption-breakdown">
                    <div className="consumption-panel-heading">
                      <div>
                        <span className="consumption-eyebrow">USO DE ENERGÍA</span>
                        <h3>Desglose por conducción</h3>
                      </div>
                    </div>
                    <div className="consumption-category-list">
                      <div><span>Ciudad</span><strong>46%</strong><i style={{ "--category-width": "46%" }} /></div>
                      <div><span>Autopista</span><strong>31%</strong><i style={{ "--category-width": "31%" }} /></div>
                      <div><span>Refrigeración</span><strong>14%</strong><i style={{ "--category-width": "14%" }} /></div>
                      <div><span>Otros</span><strong>9%</strong><i style={{ "--category-width": "9%" }} /></div>
                    </div>
                  </section>

                  <section className="consumption-insights">
                    <div className="consumption-panel-heading">
                      <div>
                        <span className="consumption-eyebrow">RENDIMIENTO</span>
                        <h3>Consejos de eficiencia</h3>
                      </div>
                    </div>
                    <div className="consumption-insight-list">
                      <div><span>92%</span><p><strong>Conducción eficiente</strong><small>Acumulaste 128 km en modo ECO.</small></p></div>
                      <div><span>-8%</span><p><strong>Menor consumo</strong><small>Tu rendimiento mejoró esta semana.</small></p></div>
                      <div><span>18:30</span><p><strong>Mejor hora</strong><small>Menor consumo entre semana.</small></p></div>
                    </div>
                  </section>
                </div>
              </div>
            )}

            {activeNav === "Vehículo" && (
              <div className="vehicle-diagram">
                <section className="vehicle-model-panel">
                  <div className="vehicle-model-heading">
                    <div>
                      <span className="consumption-eyebrow">MODELO SOLAR 2 PLAZAS</span>
                      <h3>Vista técnica del vehículo</h3>
                    </div>
                    <span className="vehicle-live-status"><i /> Sistema operativo</span>
                  </div>

                  <div className="vehicle-visual">
                    <Vehicle3DViewer />
                  </div>
                </section>

                <aside className="vehicle-system-status">
                  <div className="vehicle-status-heading">
                    <span>Estado del sistema</span>
                    <strong>Óptimo</strong>
                  </div>
                  <div className="vehicle-metric tire-pressure">
                    <div><span>Presión total de llantas</span><strong>98%</strong></div>
                    <div className="vehicle-pressure-grid">
                      <span><i /> Del. izq. <b>32 psi</b></span>
                      <span><i /> Del. der. <b>32 psi</b></span>
                      <span><i /> Tras. izq. <b>31 psi</b></span>
                      <span><i /> Tras. der. <b>31 psi</b></span>
                    </div>
                  </div>
                  <div className="vehicle-metric">
                    <div><span>Vida útil de batería</span><strong>92%</strong></div>
                    <div className="vehicle-progress"><i style={{ width: "92%" }} /></div>
                    <small>2,840 ciclos estimados restantes</small>
                  </div>
                  <div className="vehicle-metric">
                    <div><span>Panel solar</span><strong>86%</strong></div>
                    <div className="vehicle-progress solar"><i style={{ width: "86%" }} /></div>
                    <small>312 W generando ahora · 4 módulos OK</small>
                  </div>
                  <div className="vehicle-system-footer">
                    <span>Temperatura batería <strong>28°C</strong></span>
                    <span>Autonomía solar <strong>41 km</strong></span>
                  </div>
                </aside>
              </div>
            )}

            {activeNav === "Mantenimiento" && (
              <div className="kanban-board">
                <form className="kanban-task-form" onSubmit={addKanbanTask}>
                  <div className="kanban-form-title">
                    <Plus size={18} />
                    <input
                      aria-label="Nueva tarea"
                      value={newTaskTitle}
                      onChange={(event) => setNewTaskTitle(event.target.value)}
                      placeholder="Añadir tarea de mantenimiento o del día..."
                    />
                  </div>
                  <select
                    aria-label="Categoría de la tarea"
                    value={newTaskCategory}
                    onChange={(event) => setNewTaskCategory(event.target.value)}
                  >
                    <option>Vehículo</option>
                    <option>Personal</option>
                    <option>Hogar</option>
                    <option>Trabajo</option>
                  </select>
                  <input
                    aria-label="Fecha o plazo"
                    value={newTaskDue}
                    onChange={(event) => setNewTaskDue(event.target.value)}
                    placeholder="Fecha o plazo"
                  />
                  <button type="submit" disabled={!newTaskTitle.trim()}>Agregar tarea</button>
                </form>

                <div className="kanban-overview">
                  <span><strong>{kanbanTasks.filter((task) => task.status === "todo").length}</strong> pendientes</span>
                  <span><strong>{kanbanTasks.filter((task) => task.status === "doing").length}</strong> en proceso</span>
                  <span><strong>{kanbanTasks.filter((task) => task.status === "done").length}</strong> completadas</span>
                </div>

                <div className="kanban-columns">
                  {KANBAN_COLUMNS.map((column) => {
                    const columnTasks = kanbanTasks.filter((task) => task.status === column.id);
                    return (
                      <section
                        className={`kanban-column kanban-${column.id}`}
                        key={column.id}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          if (draggedTaskId) moveKanbanTask(draggedTaskId, column.id);
                          setDraggedTaskId(null);
                        }}
                      >
                        <header>
                          <div>
                            <span style={{ "--column-color": column.color }} />
                            <h3>{column.title}</h3>
                          </div>
                          <strong>{columnTasks.length}</strong>
                        </header>

                        <div className="kanban-task-list">
                          {columnTasks.map((task) => (
                            <article
                              className="kanban-task"
                              key={task.id}
                              draggable
                              onDragStart={() => setDraggedTaskId(task.id)}
                              onDragEnd={() => setDraggedTaskId(null)}
                            >
                              <div className="kanban-task-top">
                                <span className={`kanban-category ${task.category.toLowerCase()}`}>{task.category}</span>
                                <button
                                  type="button"
                                  aria-label={`Eliminar ${task.title}`}
                                  onClick={() => deleteKanbanTask(task.id)}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                              <strong>{task.title}</strong>
                              <small>{task.due}</small>
                              <div className="kanban-task-actions">
                                {KANBAN_COLUMNS.filter((target) => target.id !== column.id).map((target) => (
                                  <button
                                    type="button"
                                    key={target.id}
                                    onClick={() => moveKanbanTask(task.id, target.id)}
                                  >
                                    → {target.title}
                                  </button>
                                ))}
                              </div>
                            </article>
                          ))}
                          {!columnTasks.length && (
                            <div className="kanban-empty">Arrastra una tarea aquí</div>
                          )}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

      </main>

    </div>
  );
}

export default App;