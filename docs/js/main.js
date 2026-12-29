"use strict";

const PUBLIC_APP_URL = "";
const SIMULATED_SCAN_DURATION_MS = 8000;

const welcomeScreen = document.querySelector("#welcome-screen");
const arScreen = document.querySelector("#ar-screen");
const startButton = document.querySelector("#start-button");
const exitButton = document.querySelector("#exit-button");
const welcomeStatus = document.querySelector("#welcome-status");
const qrCodeElement = document.querySelector("#qr-code");
const qrStatus = document.querySelector("#qr-status");
const playerStatus = document.querySelector("#player-status");
const scannerGuide = document.querySelector("#scanner-guide");
const videoDemo = document.querySelector("#video-demo");
const playButton = document.querySelector("#play-button");
const restartButton = document.querySelector("#restart-button");
const soundButton = document.querySelector("#sound-button");
const video = document.querySelector("#bee-video");

let starting = false;
let experienceActive = false;
let scanTimer = null;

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

async function completeSimulatedScan() {
  scanTimer = null;
  if (arScreen.hidden) {
    return;
  }

  experienceActive = true;
  scannerGuide.hidden = true;
  videoDemo.hidden = false;
  video.muted = true;
  video.currentTime = 0;
  setControlsEnabled(true);
  setMessage(playerStatus, "Escaneo simulado completado. Iniciando el video.", false);

  try {
    await video.play();
    if (!experienceActive) {
      video.pause();
      return;
    }
    setMessage(playerStatus, "Video en reproducción sin sonido.", false);
  } catch (error) {
    if (experienceActive) {
      setMessage(playerStatus, "El navegador bloqueó la reproducción automática. Pulsa Reproducir.", true);
    }
    console.warn("El navegador bloqueó la reproducción automática del video:", error);
  }

  if (experienceActive) {
    updatePlayButton();
  }
}

async function startExperience() {
  if (starting || experienceActive) {
    return;
  }

  starting = true;
  startButton.disabled = true;
  exitButton.disabled = true;
  setMessage(welcomeStatus, "Preparando el video para la simulación…", false);

  try {
    await waitForVideoMetadata();
    experienceActive = false;
    welcomeScreen.hidden = true;
    arScreen.hidden = false;
    scannerGuide.hidden = false;
    videoDemo.hidden = true;
    setControlsEnabled(false);
    scanTimer = window.setTimeout(completeSimulatedScan, SIMULATED_SCAN_DURATION_MS);
  } catch (error) {
    welcomeScreen.hidden = false;
    arScreen.hidden = true;
    setMessage(welcomeStatus, error.message || "No se pudo preparar el video.", true);
    console.error("No se pudo preparar la simulación:", error);
  } finally {
    starting = false;
    startButton.disabled = false;
    exitButton.disabled = false;
  }
}

function exitExperience() {
  experienceActive = false;
  if (scanTimer !== null) {
    window.clearTimeout(scanTimer);
    scanTimer = null;
  }

  video.pause();
  if (video.readyState > HTMLMediaElement.HAVE_NOTHING) {
    video.currentTime = 0;
  }
  video.muted = true;
  updatePlayButton();
  updateSoundButton();
  setControlsEnabled(false);
  scannerGuide.hidden = true;
  videoDemo.hidden = true;
  arScreen.hidden = true;
  welcomeScreen.hidden = false;
  setMessage(welcomeStatus, " .", false);
  startButton.focus();
}

startButton.addEventListener("click", startExperience);
exitButton.addEventListener("click", exitExperience);

playButton.addEventListener("click", async () => {
  if (!experienceActive) {
    return;
  }

  if (video.paused) {
    try {
      await video.play();
      setMessage(playerStatus, video.muted ? "Video reproduciéndose sin sonido." : "Video reproduciéndose con sonido.", false);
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
  if (!experienceActive) {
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
  if (!experienceActive) {
    return;
  }

  if (video.muted) {
    video.muted = false;
    video.volume = 1;
    try {
      await video.play();
      if (!experienceActive) {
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
  setMessage(playerStatus, "Video finalizado. Puedes volver a empezar cuando quieras.", false);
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
