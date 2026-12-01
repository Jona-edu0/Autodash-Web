import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import "./VoiceAssistant.css";

export function VoiceAssistant({ activeTab, speechText }) {
  const [speaking, setSpeaking] = useState(false);
  const [readingTab, setReadingTab] = useState("");
  const [feedback, setFeedback] = useState("");
  const [feedbackTab, setFeedbackTab] = useState("");
  const utteranceRef = useRef(null);
  const isSpeaking = speaking && readingTab === activeTab;
  const visibleFeedback = feedbackTab === activeTab ? feedback : "";

  useEffect(() => {
    return () => {
      window.speechSynthesis?.cancel();
      utteranceRef.current = null;
    };
  }, [activeTab]);

  function stopReading() {
    window.speechSynthesis?.cancel();
    utteranceRef.current = null;
    setSpeaking(false);
  }

  function readTab() {
    if (isSpeaking) {
      stopReading();
      return;
    }

    if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance !== "function") {
      setFeedback("La lectura en voz no está disponible en este navegador.");
      setFeedbackTab(activeTab);
      return;
    }

    const text = speechText?.trim();
    if (!text) {
      setFeedback("No hay datos disponibles para leer en esta pestaña.");
      setFeedbackTab(activeTab);
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "es-MX";
    utterance.rate = 1;
    utterance.onstart = () => {
      if (utteranceRef.current !== utterance) return;
      setSpeaking(true);
      setFeedback("");
    };
    utterance.onend = () => {
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setSpeaking(false);
    };
    utterance.onerror = (event) => {
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setSpeaking(false);
      if (event.error !== "canceled" && event.error !== "interrupted") {
        setFeedback("No se pudo leer el contenido. Inténtalo de nuevo.");
        setFeedbackTab(activeTab);
      }
    };

    utteranceRef.current = utterance;
    setSpeaking(true);
    setReadingTab(activeTab);
    setFeedback("");
    setFeedbackTab("");
    window.speechSynthesis.speak(utterance);
  }

  return (
    <>
      <button
        className={`voice-assistant-launcher${isSpeaking ? " speaking" : ""}`}
        type="button"
        aria-label={isSpeaking ? "Detener lectura" : `Leer en voz alta la pestaña ${activeTab}`}
        title={isSpeaking ? "Detener lectura" : `Leer pestaña: ${activeTab}`}
        onClick={readTab}
      >
        {isSpeaking ? <VolumeX size={20} /> : <Volume2 size={20} />}
      </button>
      {visibleFeedback && <span className="voice-assistant-feedback" role="status">{visibleFeedback}</span>}
    </>
  );
}
