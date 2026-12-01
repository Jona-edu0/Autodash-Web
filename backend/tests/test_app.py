import json
import threading
import time
import unittest
from unittest.mock import patch
from urllib.request import urlopen

import uvicorn
from fastapi.testclient import TestClient

import autodash_ai.app as adapter
from autodash_ai import __main__ as server_entrypoint
from autodash_ai.app import app


CONTEXT = {
    "current_tab": "AUTODASH AI",
    "available_tabs": [
        "Inicio",
        "Navegación",
        "Multimedia",
        "Historial de consumo",
        "Vehículo",
        "Mantenimiento",
        "AUTODASH AI",
    ],
    "history_period": "week",
    "theme": "midnight",
    "background_options": ["#dfe7ee", "#d9e5df"],
    "navigation": {
        "location": "19.40000, -99.10000",
        "destination": "Destino · Ciudad",
        "distance_km": 12.5,
        "duration_min": 24.0,
        "route_available": True,
        "route_source": "simulated",
        "recommended_speed_kmh": 58,
        "next_instruction": "Ruta local simulada: sigue el recorrido recomendado.",
        "upcoming_steps": [
            {"instruction": "Inicia el recorrido", "distance": "0 m"},
            {"instruction": "Sigue la ruta", "distance": "6 km"},
        ],
        "destinations": [
            {"id": "centro", "name": "Centro Histórico", "city": "Ciudad de México"},
        ],
    },
    "weather": {
        "available": True,
        "source": "real",
        "location": "America/Mexico_City",
        "temperature_c": 22.4,
        "condition": "Parcialmente nublado",
        "humidity_percent": 48,
        "wind_kmh": 18.0,
        "uv_index": 5.2,
    },
    "history": {
        "period": "week",
        "total_kwh": 34.8,
        "average_kwh_per_100km": 5.9,
        "autonomy_km": 19.5,
        "battery_percent": 78,
        "distance_km": 589,
        "trip_count": 5,
        "chart_labels": ["Lun", "Mar"],
        "chart_values": [4.8, 5.3],
        "source": "simulated",
    },
    "maintenance": {
        "tasks": [
            {
                "id": "service-1",
                "title": "Revisar neumáticos",
                "category": "Vehículo",
                "due": "Hoy",
                "status": "todo",
            }
        ],
    },
    "multimedia": {
        "options": ["Deezer", "Radio Browser"],
        "note": "La reproducción requiere confirmación.",
    },
    "battery": {
        "percent": 78,
        "source": "Estimación de interfaz; sin sensor físico.",
    },
    "vehicle": {
        "gps_tracking": False,
        "gear": "P",
        "demo_speed_kmh": 0,
        "source": "simulated",
        "tire_pressure_percent": 98,
        "battery_life_percent": 92,
        "remaining_cycles_estimate": 2840,
        "solar_panel_percent": 86,
        "solar_output_w": 312,
        "solar_modules_ok": 4,
        "battery_temperature_c": 28,
        "solar_autonomy_km": 41,
    },
}


class AutoDashAIAdapterTests(unittest.TestCase):
    def setUp(self):
        self.auth_patch = patch(
            "autodash_ai.app._authorized",
            return_value=True,
        )
        self.auth_patch.start()
        self.addCleanup(self.auth_patch.stop)

        self.client = TestClient(app)

    def test_chat_rejects_unauthorized_request(self):
        with patch("autodash_ai.app._authorized", return_value=False):
            response = self.client.post(
                "/api/chat",
                json=self._chat_payload(),
            )

        self.assertEqual(response.status_code, 401)

        self.assertEqual(response.status_code, 401)

        self.assertEqual(response.status_code, 401)

    def test_server_entrypoint_reads_host_and_port_environment(self):
        with (
            patch.dict("os.environ", {"AUTODASH_AI_HOST": "0.0.0.0", "PORT": "8123"}),
            patch("autodash_ai.__main__.uvicorn.run") as run,
        ):
            server_entrypoint.main()

        run.assert_called_once_with("autodash_ai.app:app", host="0.0.0.0", port=8123)

    def test_server_entrypoint_defaults_to_local_host_and_port(self):
        with (
            patch.dict("os.environ", {}, clear=True),
            patch("autodash_ai.__main__.uvicorn.run") as run,
        ):
            server_entrypoint.main()

        run.assert_called_once_with("autodash_ai.app:app", host="127.0.0.1", port=8001)

    def test_server_entrypoint_rejects_invalid_ports(self):
        for port in ("invalid", "0", "65536"):
            with self.subTest(port=port):
                with (
                    patch.dict("os.environ", {"PORT": port}),
                    patch("autodash_ai.__main__.uvicorn.run") as run,
                    self.assertRaises(ValueError),
                ):
                    server_entrypoint.main()
                run.assert_not_called()

    def test_uvicorn_server_starts_and_serves_health(self):
        server = uvicorn.Server(
            uvicorn.Config(app, host="127.0.0.1", port=0, log_level="critical", access_log=False)
        )
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()

        try:
            deadline = time.monotonic() + 10
            while not server.started and thread.is_alive() and time.monotonic() < deadline:
                time.sleep(0.01)

            self.assertTrue(server.started, "Uvicorn no inició dentro del tiempo esperado.")
            port = server.servers[0].sockets[0].getsockname()[1]
            with urlopen(f"http://127.0.0.1:{port}/health", timeout=3) as response:
                self.assertEqual(response.status, 200)
                self.assertEqual(json.loads(response.read())["status"], "ok")
        finally:
            server.should_exit = True
            thread.join(timeout=5)

    def test_ask_openjarvis_preserves_sdk_cloud_integration(self):
        with (
            patch("autodash_ai.app._is_configured", return_value=True),
            patch("openjarvis.Jarvis") as jarvis_type,
        ):
            jarvis = jarvis_type.return_value.__enter__.return_value
            jarvis.ask.return_value = "Respuesta de prueba"

            result = adapter._ask_openjarvis("prompt de prueba")

        self.assertEqual(result, "Respuesta de prueba")
        jarvis_type.assert_called_once_with(
            config_path=str(adapter.CONFIG_PATH),
            engine_key="cloud",
            model=adapter.MODEL_ID,
        )
        jarvis.ask.assert_called_once_with(
            "prompt de prueba",
            context=False,
            temperature=0.3,
            max_tokens=900,
        )

    def _chat_payload(self):
        return {
            "message": "Consulta mis tareas",
            "history": [],
            "context": CONTEXT,
        }

    def test_health_does_not_claim_provider_key_was_validated(self):
        with (
            patch("autodash_ai.app._openjarvis_available", return_value=True),
            patch.dict("os.environ", {"GOOGLE_API_KEY": "test-key"}),
        ):
            response = self.client.get("/health")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json()["ready"])
        self.assertIn("Gemini se valida al enviar", response.json()["message"])

    def test_chat_uses_snapshot_and_returns_confirmable_task_proposal(self):
        model_reply = json.dumps({
            "answer": "Puedo agregar esta tarea.",
            "proposal": {
                "type": "create_task",
                "title": "Revisar frenos",
                "category": "Vehículo",
                "due": "Esta semana",
            },
        })
        with (
            patch("autodash_ai.app._is_configured", return_value=True),
            patch("autodash_ai.app._ask_openjarvis", return_value=model_reply) as ask,
        ):
            response = self.client.post("/api/chat", json=self._chat_payload())

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["reply"], "Puedo agregar esta tarea.")
        self.assertEqual(body["proposal"]["type"], "create_task")
        self.assertIn("route_source", ask.call_args.args[0])
        self.assertIn("next_instruction", ask.call_args.args[0])
        self.assertIn('"temperature_c": 22.4', ask.call_args.args[0])
        self.assertIn("sin sensor físico", ask.call_args.args[0])
        self.assertIn('"total_kwh": 34.8', ask.call_args.args[0])
        self.assertIn('"solar_output_w": 312', ask.call_args.args[0])
        self.assertIn("datos de demostración, no telemetría observada", ask.call_args.args[0])

    def test_chat_accepts_simulated_weather_and_marks_it_for_the_model(self):
        payload = self._chat_payload()
        payload["context"]["weather"].update({
            "source": "simulated",
            "condition": "Despejado",
        })
        with (
            patch("autodash_ai.app._is_configured", return_value=True),
            patch(
                "autodash_ai.app._ask_openjarvis",
                return_value=json.dumps({"answer": "El clima es una demostración.", "proposal": None}),
            ) as ask,
        ):
            response = self.client.post("/api/chat", json=payload)

        self.assertEqual(response.status_code, 200)
        prompt = ask.call_args.args[0]
        self.assertIn('"source": "simulated"', prompt)
        self.assertIn("no lo presentes como clima observado", prompt)

    def test_rejects_task_status_proposal_for_unknown_kanban_task(self):
        model_reply = json.dumps({
            "answer": "No hay una tarea válida para cambiar.",
            "proposal": {
                "type": "update_task_status",
                "task_id": "not-in-kanban",
                "status": "done",
            },
        })
        with (
            patch("autodash_ai.app._is_configured", return_value=True),
            patch("autodash_ai.app._ask_openjarvis", return_value=model_reply),
        ):
            response = self.client.post("/api/chat", json=self._chat_payload())

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["proposal"])

    def test_chat_accepts_navigation_and_confirmable_module_actions(self):
        model_reply = json.dumps({
            "answer": "Voy a abrir navegación.",
            "proposal": {"type": "navigate_tab", "tab": "Navegación"},
        })
        with (
            patch("autodash_ai.app._is_configured", return_value=True),
            patch("autodash_ai.app._ask_openjarvis", return_value=model_reply) as ask,
        ):
            response = self.client.post("/api/chat", json=self._chat_payload())

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["proposal"]["tab"], "Navegación")
        self.assertIn("select_destination", ask.call_args.args[0])
        self.assertIn("confirmación explícita", ask.call_args.args[0])

    def test_rejects_actions_outside_available_destinations_or_tabs(self):
        for proposal in (
            {"type": "select_destination", "destination_id": "invented"},
            {"type": "navigate_tab", "tab": "Configuración"},
        ):
            with self.subTest(proposal=proposal):
                model_reply = json.dumps({"answer": "Acción no disponible.", "proposal": proposal})
                with (
                    patch("autodash_ai.app._is_configured", return_value=True),
                    patch("autodash_ai.app._ask_openjarvis", return_value=model_reply),
                ):
                    response = self.client.post("/api/chat", json=self._chat_payload())

                self.assertEqual(response.status_code, 200)
                self.assertIsNone(response.json()["proposal"])

    def test_multimedia_controls_are_allowed_only_when_current_state_supports_them(self):
        payload = self._chat_payload()
        payload["context"]["multimedia"].update({
            "available": True,
            "mode": "music",
            "selected": True,
            "playing": True,
            "tracks_available": 3,
        })
        model_reply = json.dumps({
            "answer": "Pausaré la música.",
            "proposal": {"type": "control_multimedia", "action": "pause"},
        })
        with (
            patch("autodash_ai.app._is_configured", return_value=True),
            patch("autodash_ai.app._ask_openjarvis", return_value=model_reply),
        ):
            response = self.client.post("/api/chat", json=payload)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["proposal"]["action"], "pause")

        payload["context"]["multimedia"].update({"playing": False, "mode": "radio"})
        model_reply = json.dumps({
            "answer": "No hay canciones siguientes en la radio.",
            "proposal": {"type": "control_multimedia", "action": "next"},
        })
        with (
            patch("autodash_ai.app._is_configured", return_value=True),
            patch("autodash_ai.app._ask_openjarvis", return_value=model_reply),
        ):
            response = self.client.post("/api/chat", json=payload)

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["proposal"])

    def test_chat_accepts_confirmable_theme_changes_and_rejects_redundant_theme(self):
        for theme, expected in (("light", "light"), ("midnight", None)):
            with self.subTest(theme=theme):
                model_reply = json.dumps({
                    "answer": "Actualizaré el tema." if expected else "El tema ya está activo.",
                    "proposal": {"type": "set_theme", "theme": theme},
                })
                with (
                    patch("autodash_ai.app._is_configured", return_value=True),
                    patch("autodash_ai.app._ask_openjarvis", return_value=model_reply),
                ):
                    response = self.client.post("/api/chat", json=self._chat_payload())

                self.assertEqual(response.status_code, 200)
                proposal = response.json()["proposal"]
                if expected:
                    self.assertEqual(proposal["theme"], expected)
                else:
                    self.assertIsNone(proposal)

    def test_chat_surfaces_missing_provider_configuration(self):
        with patch("autodash_ai.app._is_configured", return_value=False):
            response = self.client.post("/api/chat", json=self._chat_payload())

        self.assertEqual(response.status_code, 503)
        self.assertIn("GOOGLE_API_KEY", response.json()["detail"])

    def test_chat_reports_sanitized_provider_http_error(self):
        class ProviderError(Exception):
            code = 400
            status = "INVALID_ARGUMENT"
            message = "private provider response"

        with (
            patch("autodash_ai.app._is_configured", return_value=True),
            patch("autodash_ai.app._ask_openjarvis", side_effect=ProviderError()),
        ):
            response = self.client.post("/api/chat", json=self._chat_payload())

        self.assertEqual(response.status_code, 502)
        self.assertIn("HTTP 400", response.json()["detail"])
        self.assertIn("INVALID_ARGUMENT", response.json()["detail"])
        self.assertNotIn("private provider response", response.text)

    def test_rejects_unrecognized_module_context_fields(self):
        payload = self._chat_payload()
        payload["context"]["battery"]["vehicle_connection"] = True
        response = self.client.post("/api/chat", json=payload)

        self.assertEqual(response.status_code, 422)


if __name__ == "__main__":
    unittest.main()
