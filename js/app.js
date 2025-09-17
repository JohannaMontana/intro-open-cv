// ====================
// Canvas y Video
// ====================
const video = document.createElement("video");
video.width = 640;
video.height = 480;
video.autoplay = true;
video.playsInline = true;
video.style.display = "none";
document.body.appendChild(video);

const canvas = document.getElementById("canvasOutput");
const ctx = canvas.getContext("2d");

// ====================
// Contadores y flags
// ====================
let blinkCount = 0;
let browCount = 0;
let smileCount = 0;
let isBlinking = false;
let browRaised = false;
let isSmiling = false;
let lastBrow = 0, browCooldown = 1500;
let lastSmile = 0, smileCooldown = 1000;

// ====================
// Inicializar cámara
// ====================
async function initCamera() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
    video.srcObject = stream;
    await video.play();
    console.log("Cámara iniciada ✅");
  } catch (err) {
    console.error("No se pudo abrir la cámara:", err);
  }
}

// ====================
// Funciones de medición
// ====================

async function loadCascades() {
  const loadFile = async (url) => {
    let resp = await fetch(url);
    let buffer = await resp.arrayBuffer();
    let data = new Uint8Array(buffer);
    cv.FS_createDataFile("/", url.split("/").pop(), data, true, false, false);
  };

  await loadFile("assets/haarcascades/haarcascade_frontalface_default.xml");
  await loadFile("assets/haarcascades/haarcascade_smile.xml");

  faceCascade = new cv.CascadeClassifier();
  smileCascade = new cv.CascadeClassifier();

  faceCascade.load("haarcascade_frontalface_default.xml");
  smileCascade.load("haarcascade_smile.xml");
}




function getDistance(p1, p2) {
  return Math.hypot(p1.x - p2.x, p1.y - p2.y);
}

// EAR (Eye Aspect Ratio) para parpadeo
function computeEAR(landmarks, eyeIndices) {
  const p1 = landmarks[eyeIndices[0]];
  const p2 = landmarks[eyeIndices[1]];
  const p3 = landmarks[eyeIndices[2]];
  const p4 = landmarks[eyeIndices[3]];
  const p5 = landmarks[eyeIndices[4]];
  const p6 = landmarks[eyeIndices[5]];

  const vertical = getDistance(p2, p6) + getDistance(p3, p5);
  const horizontal = getDistance(p1, p4);
  return vertical / (2 * horizontal);
}

// Promedio Y
function averageY(indices, landmarks) {
  let sum = 0;
  indices.forEach(i => sum += landmarks[i].y);
  return sum / indices.length;
}

// ====================
// MediaPipe FaceMesh
// ====================
let faceMesh, mpCamera;

function setupFaceMesh() {
  faceMesh = new FaceMesh({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
  });

  faceMesh.setOptions({
    maxNumFaces: 1,
    refineLandmarks: true,
    minDetectionConfidence: 0.6,
    minTrackingConfidence: 0.6
  });

  faceMesh.onResults(onResults);

  mpCamera = new Camera(video, {
    onFrame: async () => await faceMesh.send({ image: video }),
    width: 640,
    height: 480
  });
  mpCamera.start();
}

// ====================
// Procesamiento de resultados
// ====================
function onResults(results) {
  if (!results.multiFaceLandmarks) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

  const landmarks = results.multiFaceLandmarks[0];
  const now = Date.now();

  // --- Puntos importantes ---
  const leftEyeIndices = [33, 160, 158, 133, 153, 144];
  const rightEyeIndices = [362, 385, 387, 263, 373, 380];

  // Cejas mejoradas
  const leftBrow = [70, 63, 105];      // ceja izquierda
  const rightBrow = [300, 293, 334];   // ceja derecha
  const leftEyeTopIndices = [159, 160, 161];
  const rightEyeTopIndices = [386, 385, 387];

  const lips = [13, 14]; // labios central superior e inferior

  // --- Dibujar puntos guía ---
  ctx.fillStyle = "red"; // ojos
  [...leftEyeIndices, ...rightEyeIndices].forEach(i => {
    const x = landmarks[i].x * canvas.width;
    const y = landmarks[i].y * canvas.height;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 2 * Math.PI);
    ctx.fill();
  });

  ctx.fillStyle = "blue"; // cejas
  [...leftBrow, ...rightBrow].forEach(i => {
    const x = landmarks[i].x * canvas.width;
    const y = landmarks[i].y * canvas.height;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, 2 * Math.PI);
    ctx.fill();
  });

  ctx.fillStyle = "lime"; // labios
  lips.forEach(i => {
    const x = landmarks[i].x * canvas.width;
    const y = landmarks[i].y * canvas.height;
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 2 * Math.PI);
    ctx.fill();
  });

  // --- Parpadeos ---
  const leftEAR = computeEAR(landmarks, leftEyeIndices);
  const rightEAR = computeEAR(landmarks, rightEyeIndices);
  const ear = (leftEAR + rightEAR) / 2.0;

  if (ear < 0.22 && !isBlinking) isBlinking = true;
  else if (ear >= 0.22 && isBlinking) {
    blinkCount++;
    document.getElementById("eyeCount").textContent = blinkCount;
    isBlinking = false;
  }

  // --- Cejas levantadas ---
  const leftEyeY = averageY(leftEyeTopIndices, landmarks);
  const rightEyeY = averageY(rightEyeTopIndices, landmarks);
  const leftBrowY = averageY(leftBrow, landmarks);
  const rightBrowY = averageY(rightBrow, landmarks);

  const distLeft = (leftEyeY - leftBrowY) * canvas.height;
  const distRight = (rightEyeY - rightBrowY) * canvas.height;
  const avgDist = (distLeft + distRight) / 2;

  if (avgDist > 8 && !browRaised && (now - lastBrow > browCooldown)) {
    browCount++;
    document.getElementById("eyebrowCount").textContent = browCount;
    browRaised = true;
    lastBrow = now;
  } else if (avgDist <= 8) {
    browRaised = false;
  }

  // --- Sonrisa / abrir boca ---
  const upperLip = landmarks[lips[0]];
  const lowerLip = landmarks[lips[1]];
  const lipDist = (lowerLip.y - upperLip.y) * canvas.height;

  if (lipDist > 6 && !isSmiling && (now - lastSmile > smileCooldown)) {
    smileCount++;
    document.getElementById("mouthCount").textContent = smileCount;
    isSmiling = true;
    lastSmile = now;
  } else if (lipDist <= 6) {
    isSmiling = false;
  }
}

// ====================
// Inicialización
// ====================
async function init() {
  console.log("Cargando OpenCV...");
  await initCamera();
  console.log("OpenCV cargado correctamente");
  setupFaceMesh();
  
}

init();
