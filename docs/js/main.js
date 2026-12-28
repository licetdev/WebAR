"use strict";

const PUBLIC_APP_URL = "";

const welcomeScreen = document.querySelector("#welcome-screen");
const arScreen = document.querySelector("#ar-screen");
const startButton = document.querySelector("#start-button");
const exitButton = document.querySelector("#exit-button");
const welcomeStatus = document.querySelector("#welcome-status");
const qrCodeElement = document.querySelector("#qr-code");
const qrStatus = document.querySelector("#qr-status");
const scanMessage = document.querySelector("#scan-message");
const playerStatus = document.querySelector("#player-status");
const playButton = document.querySelector("#play-button");
const restartButton = document.querySelector("#restart-button");
const soundButton = document.querySelector("#sound-button");
const scene = document.querySelector("#ar-scene");
const target = document.querySelector("#card-target");
const video = document.querySelector("#bee-video");
const videoPlane = document.querySelector("#bee-video-plane");

const markerAspectRatio = 1024 / 576;
let mindarSystem = null;
let markerVisible = false;
let starting = false;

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
    const publicUrl = getPublicAppUrl();
    new window.QRCode(qrCodeElement, {
      text: publicUrl,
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
        "En publicación se usará la dirección pública de esta página. En local, configura PUBLIC_APP_URL para escanear desde otro dispositivo.",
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

function fitVideoToMarker() {
  if (!video.videoWidth || !video.videoHeight) {
    return;
  }

  const videoAspectRatio = video.videoWidth / video.videoHeight;
  let width = 1;
  let height = 1 / markerAspectRatio;

  if (videoAspectRatio > markerAspectRatio) {
    height = width / videoAspectRatio;
  } else {
    width = height * videoAspectRatio;
  }

  videoPlane.setAttribute("width", width);
  videoPlane.setAttribute("height", height);
}

function handleTargetFound() {
  markerVisible = true;
  videoPlane.setAttribute("visible", true);
  setControlsEnabled(true);
  setMessage(scanMessage, "¡Tarjeta reconocida! Pulsa Reproducir para iniciar el video.", false);
  setMessage(playerStatus, "El video aparecerá sobre la tarjeta.", false);
}

function handleTargetLost() {
  markerVisible = false;
  video.pause();
  videoPlane.setAttribute("visible", false);
  setControlsEnabled(false);
  setMessage(scanMessage, "Se perdió la tarjeta. Apunta hacia la tarjeta digital.", false);
  setMessage(playerStatus, "Video en pausa hasta volver a reconocer la tarjeta.", false);
}

function waitForScene() {
  if (scene.hasLoaded) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    scene.addEventListener("loaded", resolve, { once: true });
  });
}

function waitForVideoMetadata() {
  if (video.readyState >= HTMLMediaElement.HAVE_METADATA) {
    return Promise.resolve();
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

function getStartErrorMessage(error) {
  if (error && error.message && error.message.startsWith("No se pudo cargar el video")) {
    return error.message;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return "Este navegador no permite utilizar la cámara. Prueba con una versión reciente de Safari o Chrome.";
  }

  if (error && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError")) {
    return "No se concedió permiso para utilizar la cámara. Permítelo en el navegador e inténtalo de nuevo.";
  }

  if (error && (error.name === "NotFoundError" || error.name === "DevicesNotFoundError")) {
    return "No se encontró una cámara disponible en este dispositivo.";
  }

  if (error && (error.name === "NotReadableError" || error.name === "TrackStartError")) {
    return "No se pudo iniciar la cámara. Cierra otras aplicaciones que la estén usando e inténtalo de nuevo.";
  }

  return "No se pudo iniciar la experiencia. Comprueba los permisos, la conexión y el archivo targets.mind.";
}

async function startExperience() {
  if (starting) {
    return;
  }

  if (!window.isSecureContext) {
    setMessage(welcomeStatus, "La cámara requiere HTTPS. Publica el sitio con HTTPS o pruébalo desde localhost.", true);
    return;
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setMessage(welcomeStatus, "Este navegador no admite el acceso necesario a la cámara.", true);
    return;
  }

  starting = true;
  startButton.disabled = true;
  exitButton.disabled = true;
  setMessage(welcomeStatus, "Preparando el video y la cámara…", false);

  try {
    await waitForVideoMetadata();
    fitVideoToMarker();
    await waitForScene();

    mindarSystem = scene.systems["mindar-image-system"];
    if (!mindarSystem) {
      throw new Error("MindAR no está disponible. Comprueba la conexión a Internet y vuelve a cargar la página.");
    }

    welcomeScreen.hidden = true;
    arScreen.hidden = false;
    setControlsEnabled(false);
    setMessage(scanMessage, "Apunta hacia la tarjeta digital", false);
    await mindarSystem.start();
  } catch (error) {
    if (mindarSystem) {
      try {
        await mindarSystem.stop();
      } catch (stopError) {
        console.error("No se pudo liberar la cámara después del error:", stopError);
      }
    }

    arScreen.hidden = true;
    welcomeScreen.hidden = false;
    setMessage(welcomeStatus, getStartErrorMessage(error), true);
    console.error("No se pudo iniciar WebAR:", error);
  } finally {
    starting = false;
    startButton.disabled = false;
    exitButton.disabled = false;
  }
}

async function exitExperience() {
  video.pause();
  video.currentTime = 0;
  video.muted = true;
  updatePlayButton();
  updateSoundButton();
  markerVisible = false;
  videoPlane.setAttribute("visible", false);
  setControlsEnabled(false);

  try {
    if (mindarSystem) {
      await mindarSystem.stop();
    }
  } catch (error) {
    setMessage(welcomeStatus, "No se pudo detener correctamente la cámara. Cierra esta pestaña para liberarla.", true);
    console.error("No se pudo detener MindAR:", error);
  } finally {
    arScreen.hidden = true;
    welcomeScreen.hidden = false;
    startButton.focus();
  }
}

startButton.addEventListener("click", startExperience);
exitButton.addEventListener("click", exitExperience);

target.addEventListener("targetFound", handleTargetFound);
target.addEventListener("targetLost", handleTargetLost);

playButton.addEventListener("click", async () => {
  if (!markerVisible) {
    return;
  }

  if (video.paused) {
    try {
      await video.play();
      setMessage(playerStatus, video.muted ? "Video reproduciéndose sin sonido." : "Video reproduciéndose con sonido.", false);
    } catch (error) {
      setMessage(playerStatus, "El navegador no pudo reproducir el video. Vuelve a tocar Reproducir.", true);
      console.error("No se pudo reproducir el video:", error);
    }
  } else {
    video.pause();
    setMessage(playerStatus, "Video en pausa.", false);
  }

  updatePlayButton();
});

restartButton.addEventListener("click", async () => {
  if (!markerVisible) {
    return;
  }

  video.currentTime = 0;
  try {
    await video.play();
    setMessage(playerStatus, video.muted ? "Video reiniciado sin sonido." : "Video reiniciado con sonido.", false);
  } catch (error) {
    setMessage(playerStatus, "No se pudo reiniciar el video. Vuelve a tocar Reproducir.", true);
    console.error("No se pudo reiniciar el video:", error);
  }
  updatePlayButton();
});

soundButton.addEventListener("click", () => {
  if (!markerVisible) {
    return;
  }

  video.muted = !video.muted;
  updateSoundButton();
  setMessage(
    playerStatus,
    video.muted ? "Sonido desactivado." : "Sonido activado. Si el video está en pausa, toca Reproducir.",
    false
  );
});

video.addEventListener("loadedmetadata", fitVideoToMarker);
video.addEventListener("play", updatePlayButton);
video.addEventListener("pause", updatePlayButton);
video.addEventListener("ended", () => {
  setMessage(playerStatus, "¡Fin del video! Puedes volver a empezar cuando quieras.", false);
  updatePlayButton();
});
video.addEventListener("error", () => {
  setControlsEnabled(false);
  setMessage(playerStatus, "No se encontró o no se pudo leer el video MP4.", true);
});

video.muted = true;
setControlsEnabled(false);
updatePlayButton();
updateSoundButton();
renderWelcomeQr();
