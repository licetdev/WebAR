"use strict";

const PUBLIC_APP_URL = "";
const SIMULATED_SCAN_DURATION_MS = 8000;
const isQrEntry = new URLSearchParams(window.location.search).get("source") === "qr";

const welcomeScreen = document.querySelector("#welcome-screen");
const arScreen = document.querySelector("#ar-screen");
const startButton = document.querySelector("#start-button");
const exitButton = document.querySelector("#exit-button");
const welcomeStatus = document.querySelector("#welcome-status");
const qrCodeElement = document.querySelector("#qr-code");
const qrStatus = document.querySelector("#qr-status");
const scanExplanation = document.querySelector("#scan-explanation");
const playerStatus = document.querySelector("#player-status");
const arScene = document.querySelector("#ar-scene");
const targetAnchor = document.querySelector("#target-anchor");
const simulationContent = document.querySelector("#simulation-content");
const simulatedScan = document.querySelector("#simulated-scan");
const playButton = document.querySelector("#play-button");
const restartButton = document.querySelector("#restart-button");
const soundButton = document.querySelector("#sound-button");
const video = document.querySelector("#bee-video");

let starting = false;
let scannerStarted = false;
let targetDetected = false;
let simulationActive = false;
let scanTimer = null;
let startAttempt = 0;
let mindarSystem = null;
let cancelStartWait = null;

function setMessage(element, message, isError) {
  element.textContent = message;
  element.classList.toggle("is-error", Boolean(isError));
}

function isLocalAddress(hostname) {
  const host = hostname.toLowerCase();
  return host === "localhost"
    || host === "127.0.0.1"
    || host === "::1"
    || host === "[::1]"
    || host.endsWith(".localhost");
}

function getPublicAppUrl() {
  if (PUBLIC_APP_URL.trim()) {
    const configuredUrl = new URL(PUBLIC_APP_URL);
    if (configuredUrl.protocol !== "https:") {
      throw new Error("PUBLIC_APP_URL debe ser una dirección HTTPS pública.");
    }
    configuredUrl.search = "";
    configuredUrl.hash = "";
    return configuredUrl.href;
  }

  const currentUrl = new URL(window.location.href);
  currentUrl.search = "";
  currentUrl.hash = "";
  return currentUrl.href;
}

function renderWelcomeQr() {
  if (!window.QRCode || typeof window.QRCode !== "function") {
    setMessage(qrStatus, "No se pudo cargar el generador del QR. Revisa tu conexión.", true);
    return;
  }

  qrCodeElement.replaceChildren();

  try {
    const qrUrl = new URL(getPublicAppUrl());
    qrUrl.searchParams.set("source", "qr");
    new window.QRCode(qrCodeElement, {
      text: qrUrl.href,
      width: 224,
      height: 224,
      colorDark: "#252525",
      colorLight: "#ffffff",
      correctLevel: window.QRCode.CorrectLevel.M
    });

    if (!qrCodeElement.querySelector("canvas, img")) {
      throw new Error("El generador no creó la imagen QR.");
    }

    if (!PUBLIC_APP_URL && isLocalAddress(window.location.hostname)) {
      setMessage(
        qrStatus,
        "En publicación se usará la dirección pública de esta página. En local, configura PUBLIC_APP_URL para abrirla desde otro dispositivo.",
        true
      );
    } else {
      setMessage(qrStatus, "Escanea el código para abrir esta aplicación en tu celular.", false);
    }
  } catch (error) {
    setMessage(qrStatus, error.message || "No se pudo generar el código QR.", true);
    console.error("No se pudo generar el código QR:", error);
  }
}

function renderWelcomeInstructions() {
  scanExplanation.textContent = isQrEntry
    ? "Apunta la cámara trasera a la portada. Cuando MindAR la reconozca, el video aparecerá sobre ella en este celular."
    : "En este acceso, el escaneo se simula y la portada con el video tendrá movimiento de realidad aumentada. Para escanear una portada real, abre el QR con tu celular.";
}

function canControlVideo() {
  return targetDetected || simulationActive;
}

function setControlsEnabled(enabled) {
  playButton.disabled = !enabled;
  restartButton.disabled = !enabled;
  soundButton.disabled = !enabled;
}

function updatePlayButton() {
  playButton.textContent = video.paused ? "Reproducir" : "Pausar";
}

function updateSoundButton() {
  soundButton.textContent = video.muted ? "Activar sonido" : "Silenciar";
}

function waitForVideoMetadata() {
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
    return Promise.resolve();
  }
  if (video.error) {
    return Promise.reject(new Error("No se pudo cargar el video MP4. Comprueba que esté publicado en docs/assets/videos."));
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("loadedmetadata", onLoaded);
      video.removeEventListener("error", onError);
    };
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("No se pudo cargar el video MP4. Comprueba que esté publicado en docs/assets/videos."));
    };

    video.addEventListener("loadedmetadata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.load();
  });
}

function waitForSceneLoad() {
  if (arScene.hasLoaded) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    arScene.addEventListener("loaded", resolve, { once: true });
  });
}

async function verifyTargetFile() {
  let response;
  try {
    response = await fetch(new URL("targets.mind", window.location.href), { method: "HEAD" });
  } catch (error) {
    throw new Error(`No se pudo cargar targets.mind: ${error.message}`);
  }
  if (!response.ok) {
    throw new Error(`No se encontró targets.mind (HTTP ${response.status}).`);
  }
}

function waitForMindarReady() {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      arScene.removeEventListener("arReady", onReady);
      arScene.removeEventListener("arError", onError);
      cancelStartWait = null;
    };
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = (event) => {
      cleanup();
      reject(new Error(event.detail && event.detail.error ? event.detail.error : "MindAR no pudo iniciar la cámara."));
    };
    const onCancel = () => {
      cleanup();
      reject(new Error("Se canceló el inicio del escaneo."));
    };

    cancelStartWait = onCancel;
    arScene.addEventListener("arReady", onReady, { once: true });
    arScene.addEventListener("arError", onError, { once: true });
    try {
      mindarSystem.start();
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

function getStartupErrorMessage(error) {
  const errorName = error && error.name ? error.name : "";
  const errorDetail = error && error.message ? error.message : (error && error.error ? error.error : "");
  const errorMessage = errorDetail ? ` ${errorDetail}` : "";

  if (!window.isSecureContext && !isLocalAddress(window.location.hostname)) {
    return "La cámara requiere una conexión HTTPS segura.";
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    return "Este navegador no permite acceder a la cámara. Prueba con un navegador móvil actualizado.";
  }
  if (errorName === "NotAllowedError" || errorName === "PermissionDeniedError" || errorName === "SecurityError") {
    return "No se concedió permiso para usar la cámara. Permítelo en el navegador y vuelve a iniciar.";
  }
  if (errorName === "NotFoundError" || errorName === "DevicesNotFoundError") {
    return "No se encontró una cámara disponible en este dispositivo.";
  }
  if (errorName === "NotReadableError" || errorName === "TrackStartError") {
    return "No se pudo iniciar la cámara. Cierra otras aplicaciones que la estén usando e inténtalo de nuevo.";
  }
  if (/VIDEO_FAIL/.test(errorDetail)) {
    return "No se pudo acceder a la cámara. Comprueba el permiso y que otra aplicación no la esté usando.";
  }
  if (/targets\.mind|target|fetch/i.test(errorMessage)) {
    return `No se pudo cargar el marcador targets.mind.${errorMessage}`;
  }

  return `No se pudo iniciar el escaneo.${errorMessage}`;
}

async function startExperience() {
  if (starting || scannerStarted || simulationActive || scanTimer !== null) {
    return;
  }

  starting = true;
  const currentAttempt = ++startAttempt;
  startButton.disabled = true;
  exitButton.disabled = true;
  setMessage(welcomeStatus, "", false);

  try {
    if (!window.AFRAME) {
      throw new Error("No se pudo cargar A-Frame. Revisa tu conexión e inténtalo de nuevo.");
    }

    await waitForVideoMetadata();
    await waitForSceneLoad();

    welcomeScreen.hidden = true;
    arScreen.hidden = false;
    exitButton.disabled = false;
    await new Promise((resolve) => window.requestAnimationFrame(resolve));
    if (typeof arScene.resize === "function") {
      arScene.resize();
    }
    targetDetected = false;
    simulationActive = false;
    simulationContent.setAttribute("visible", false);
    setControlsEnabled(false);

    if (!isQrEntry) {
      simulatedScan.hidden = false;
      setMessage(playerStatus, "Escaneo automático de la portada en curso…", false);
      scanTimer = window.setTimeout(completeSimulatedScan, SIMULATED_SCAN_DURATION_MS);
    } else {
      if (!window.isSecureContext && !isLocalAddress(window.location.hostname)) {
        throw new Error("La cámara requiere HTTPS.");
      }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
        throw new Error("Este navegador no permite acceder a la cámara.");
      }

      await verifyTargetFile();
      mindarSystem = arScene.systems["mindar-image-system"];
      if (!mindarSystem) {
        throw new Error("No se pudo preparar MindAR para reconocer la portada.");
      }

      simulatedScan.hidden = true;
      setMessage(playerStatus, "Permite el acceso a la cámara y apunta hacia la portada de la tarjeta.", false);
      await waitForMindarReady();
      if (currentAttempt !== startAttempt || arScreen.hidden) {
        if (scannerStarted) {
          await stopScanner();
        }
        return;
      }

      setMessage(playerStatus, "Cámara activa. Apunta hacia la portada de la tarjeta.", false);
    }
  } catch (error) {
    if (currentAttempt === startAttempt) {
      arScreen.hidden = false;
      welcomeScreen.hidden = true;
      setControlsEnabled(false);
      setMessage(playerStatus, isQrEntry ? getStartupErrorMessage(error) : error.message, true);
      console.error("No se pudo iniciar la experiencia:", error);
    }
  } finally {
    if (currentAttempt === startAttempt) {
      starting = false;
      startButton.disabled = false;
      exitButton.disabled = false;
    }
  }
}

async function completeSimulatedScan() {
  scanTimer = null;
  if (arScreen.hidden) {
    return;
  }

  simulatedScan.hidden = true;
  simulationContent.setAttribute("visible", true);
  simulationActive = true;
  video.muted = true;
  video.currentTime = 0;
  setControlsEnabled(true);
  setMessage(playerStatus, "Escaneo simulado completado. La portada y el video se muestran como AR.", false);

  try {
    await video.play();
    if (!simulationActive) {
      video.pause();
      return;
    }
    setMessage(playerStatus, "Video en movimiento, reproduciéndose sin sonido.", false);
  } catch (error) {
    if (simulationActive) {
      setMessage(playerStatus, "Pulsa Reproducir para iniciar el video.", true);
    }
    console.warn("El navegador bloqueó la reproducción automática del video:", error);
  }

  if (simulationActive) {
    updatePlayButton();
  }
}

async function stopScanner() {
  if (!scannerStarted || !mindarSystem) {
    return;
  }

  scannerStarted = false;
  await mindarSystem.stop();
}

async function exitExperience() {
  startAttempt++;
  starting = false;
  startButton.disabled = false;
  exitButton.disabled = false;
  if (scanTimer !== null) {
    window.clearTimeout(scanTimer);
    scanTimer = null;
  }
  if (cancelStartWait) {
    cancelStartWait();
  }
  targetDetected = false;
  simulationActive = false;
  simulatedScan.hidden = true;
  simulationContent.setAttribute("visible", false);
  video.pause();
  if (video.readyState > HTMLMediaElement.HAVE_NOTHING) {
    video.currentTime = 0;
  }
  video.muted = true;
  updatePlayButton();
  updateSoundButton();
  setControlsEnabled(false);

  try {
    await stopScanner();
  } catch (error) {
    setMessage(welcomeStatus, "No se pudo detener la cámara correctamente. Cierra esta pestaña para liberarla.", true);
    console.error("No se pudo detener la cámara:", error);
  }

  arScreen.hidden = true;
  welcomeScreen.hidden = false;
  startButton.focus();
}

async function handleTargetFound() {
  targetDetected = true;
  setControlsEnabled(true);
  if (video.ended) {
    video.currentTime = 0;
  }

  try {
    await video.play();
    if (!targetDetected) {
      video.pause();
      return;
    }
    setMessage(
      playerStatus,
      video.muted ? "¡Abejita encontrada! Reproduciendo sin sonido." : "¡Abejita encontrada! Reproduciendo con sonido.",
      false
    );
  } catch (error) {
    if (targetDetected) {
      setMessage(playerStatus, "¡Abejita encontrada! Pulsa Reproducir para iniciar el video.", false);
    }
    console.warn("El navegador bloqueó la reproducción automática del video:", error);
  }

  if (targetDetected) {
    updatePlayButton();
  }
}

function handleTargetLost() {
  targetDetected = false;
  video.pause();
  setControlsEnabled(false);
  setMessage(playerStatus, "No se detecta la portada. Vuelve a apuntar la cámara hacia ella.", false);
}

startButton.addEventListener("click", startExperience);
exitButton.addEventListener("click", exitExperience);
targetAnchor.addEventListener("targetFound", handleTargetFound);
targetAnchor.addEventListener("targetLost", handleTargetLost);

playButton.addEventListener("click", async () => {
  if (!canControlVideo()) {
    return;
  }

  if (video.paused) {
    try {
      await video.play();
      if (canControlVideo()) {
        setMessage(playerStatus, video.muted ? "Video reproduciéndose sin sonido." : "Video reproduciéndose con sonido.", false);
      }
    } catch (error) {
      setMessage(playerStatus, "No se pudo reproducir el video. Vuelve a tocar Reproducir.", true);
      console.error("No se pudo reproducir el video:", error);
    }
  } else {
    video.pause();
    setMessage(playerStatus, "Video en pausa.", false);
  }

  updatePlayButton();
});

restartButton.addEventListener("click", async () => {
  if (!canControlVideo()) {
    return;
  }

  video.currentTime = 0;
  try {
    await video.play();
    setMessage(playerStatus, video.muted ? "Video reiniciado sin sonido." : "Video reiniciado con sonido.", false);
  } catch (error) {
    setMessage(playerStatus, "No se pudo reiniciar el video.", true);
    console.error("No se pudo reiniciar el video:", error);
  }
  updatePlayButton();
});

soundButton.addEventListener("click", async () => {
  if (!canControlVideo()) {
    return;
  }

  if (video.muted) {
    video.muted = false;
    video.volume = 1;
    try {
      await video.play();
      if (!canControlVideo()) {
        video.pause();
        return;
      }
      setMessage(playerStatus, "Sonido activado.", false);
    } catch (error) {
      video.muted = true;
      setMessage(playerStatus, "El navegador no pudo activar el sonido.", true);
      console.error("No se pudo activar el sonido del video:", error);
    }
  } else {
    video.muted = true;
    setMessage(playerStatus, "Sonido desactivado.", false);
  }

  updateSoundButton();
});

video.addEventListener("play", updatePlayButton);
video.addEventListener("pause", updatePlayButton);
video.addEventListener("ended", () => {
  setMessage(
    playerStatus,
    simulationActive ? "Video finalizado. Puedes volver a empezar." : "Video finalizado. Puedes volver a empezar mientras la portada siga detectada.",
    false
  );
  updatePlayButton();
});
video.addEventListener("error", () => {
  setControlsEnabled(false);
  setMessage(playerStatus, "No se encontró o no se pudo leer el video MP4.", true);
});

arScene.addEventListener("arError", (event) => {
  setMessage(playerStatus, getStartupErrorMessage(event.detail), true);
});
arScene.addEventListener("arReady", () => {
  scannerStarted = true;
  if (arScreen.hidden) {
    stopScanner().catch((error) => {
      console.error("No se pudo liberar la cámara después de cancelar el inicio:", error);
    });
  }
});

window.addEventListener("pagehide", () => {
  if (scanTimer !== null) {
    window.clearTimeout(scanTimer);
    scanTimer = null;
  }
  video.pause();
  stopScanner().catch((error) => {
    console.error("No se pudo liberar la cámara al cerrar la página:", error);
  });
});

renderWelcomeInstructions();
video.muted = true;
setControlsEnabled(false);
updatePlayButton();
updateSoundButton();
renderWelcomeQr();
