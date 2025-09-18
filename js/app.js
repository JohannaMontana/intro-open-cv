// ====================
// Video y Canvas
// ====================
const video = document.createElement("video");
video.width = 480;
video.height = 360;
video.autoplay = true;
video.playsInline = true;
video.style.display = "none";
document.body.appendChild(video);

const canvas = document.getElementById("canvasOutput");
canvas.width = video.width;
canvas.height = video.height;
const ctx = canvas.getContext("2d");

// Canvas para OpenCV
const canvasCV = document.createElement("canvas");
canvasCV.width = video.width;
canvasCV.height = video.height;
canvasCV.style.position = "absolute";
canvasCV.style.top = "0";
canvasCV.style.left = "0";
canvasCV.style.zIndex = "0"; // debajo del canvas principal
document.body.appendChild(canvasCV);
const ctxCV = canvasCV.getContext("2d");

// ====================
// Contadores y flags
// ====================
let blinkCount = 0, browCount = 0, smileCount = 0;
let isBlinking = false, isSmiling = false;
let browRest = null;
let lastBlink = 0, lastSmile = 0;
const blinkCooldown = 5;   // frames
const smileCooldown = 10;  // frames

// ====================
// Thresholds
// ====================
let EAR_THRESHOLD = 0.22;      // parpadeos
let SMILE_THRESHOLD = 0.03;    // labios
let BROW_SENSITIVITY = 0.015;  // cejas

// ====================
// Filtros OpenCV
// ====================
let currentFilter = "none"; // none, gray, blur, canny
function applyOpenCVFilter() {
    // leer frame del video directamente en el canvas principal
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    let src = cv.imread(canvas); // ahora toma el canvas principal
    let dst = new cv.Mat();

    switch(currentFilter) {
        case "gray":
            cv.cvtColor(src, dst, cv.COLOR_RGBA2GRAY);
            cv.cvtColor(dst, dst, cv.COLOR_GRAY2RGBA);
            break;
        case "blur":
            cv.GaussianBlur(src, dst, new cv.Size(7,7), 0);
            break;
        case "canny":
            cv.Canny(src, dst, 50, 150);
            cv.cvtColor(dst, dst, cv.COLOR_GRAY2RGBA);
            break;
        default:
            src.copyTo(dst);
    }
    cv.imshow(canvas, dst); // dibuja el frame filtrado en el mismo canvas
    src.delete(); dst.delete();
}


// ====================
// Funciones auxiliares
// ====================
function distance(p1,p2){ return Math.hypot(p1.x-p2.x,p1.y-p2.y); }

function computeEAR(landmarks, eyeIndices){
    const [p1,p2,p3,p4,p5,p6] = eyeIndices.map(i=>landmarks[i]);
    const vertical = distance(p2,p6)+distance(p3,p5);
    const horizontal = distance(p1,p4);
    return vertical/(2*horizontal);
}

function avgY(indices, landmarks){
    return indices.reduce((sum,i)=>sum+landmarks[i].y,0)/indices.length;
}

function drawLine(indices, landmarks, color){
    ctx.beginPath();
    ctx.moveTo(landmarks[indices[0]].x*canvas.width, landmarks[indices[0]].y*canvas.height);
    for(let i=1;i<indices.length;i++){
        const p=landmarks[indices[i]];
        ctx.lineTo(p.x*canvas.width,p.y*canvas.height);
    }
    ctx.strokeStyle=color;
    ctx.lineWidth=2;
    ctx.stroke();
}

// ====================
// Cejas
// ====================
const leftBrowPoints=[70,63,105,66,107];
const rightBrowPoints=[300,293,334,296,336];
const leftEyePoints=[159,145,144,160];
const rightEyePoints=[386,374,373,385];

function getBrowDistance(landmarks){
    const avgBrowY = (avgY(leftBrowPoints,landmarks)+avgY(rightBrowPoints,landmarks))/2;
    const avgEyeY  = (avgY(leftEyePoints,landmarks)+avgY(rightEyePoints,landmarks))/2;
    return avgEyeY - avgBrowY;
}

function detectBrow(landmarks){
    const dist = getBrowDistance(landmarks);
    if(browRest===null){ browRest=dist; return; }
    const delta = Math.abs(dist - browRest);
    if(delta>BROW_SENSITIVITY){
        browCount++;
        document.getElementById("eyebrowCount").textContent=browCount;
        browRest=dist;
    }
}

// ====================
// MediaPipe FaceMesh
// ====================
let faceMesh, mpCamera;
function setupFaceMesh(){
    faceMesh = new FaceMesh({locateFile:(file)=>`https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`});
    faceMesh.setOptions({maxNumFaces:1, refineLandmarks:true, minDetectionConfidence:0.6, minTrackingConfidence:0.6});
    faceMesh.onResults(onResults);
    mpCamera = new Camera(video,{onFrame: async()=>await faceMesh.send({image:video}), width:video.width, height:video.height});
    mpCamera.start();
}

// ====================
// Procesamiento de resultados
// ====================
// ====================
// onResults modificado
// ====================
function onResults(results){
    if(!results.multiFaceLandmarks) return;
    const landmarks = results.multiFaceLandmarks[0];

    // 1️⃣ Aplicar filtro OpenCV directamente sobre el canvas principal
    applyOpenCVFilter();

    // 2️⃣ Dibujar landmarks y contadores encima
    const xs = landmarks.map(p=>p.x), ys = landmarks.map(p=>p.y);
    const minX=Math.min(...xs)*canvas.width, maxX=Math.max(...xs)*canvas.width;
    const minY=Math.min(...ys)*canvas.height, maxY=Math.max(...ys)*canvas.height;
    ctx.strokeStyle="green"; ctx.lineWidth=2;
    ctx.strokeRect(minX,minY,maxX-minX,maxY-minY);

    // Parpadeos
    const leftEye=[33,160,158,133,153,144];
    const rightEye=[362,385,387,263,373,380];
    const ear = (computeEAR(landmarks,leftEye)+computeEAR(landmarks,rightEye))/2;
    if(ear<EAR_THRESHOLD && !isBlinking) isBlinking=true;
    else if(ear>=EAR_THRESHOLD && isBlinking && lastBlink>=blinkCooldown){
        blinkCount++; document.getElementById("eyeCount").textContent=blinkCount;
        isBlinking=false; lastBlink=0;
    }
    lastBlink++;

    drawLine(leftBrowPoints,landmarks,"magenta");
    drawLine(rightBrowPoints,landmarks,"magenta");
    detectBrow(landmarks);

    const upperLip=landmarks[13], lowerLip=landmarks[14];
    const lipDist = (lowerLip.y - upperLip.y);
    ctx.strokeStyle="yellow"; ctx.lineWidth=2;
    ctx.beginPath();
    ctx.moveTo(upperLip.x*canvas.width,upperLip.y*canvas.height);
    ctx.lineTo(lowerLip.x*canvas.width,lowerLip.y*canvas.height);
    ctx.stroke();
    if(lipDist>SMILE_THRESHOLD && !isSmiling && lastSmile>=smileCooldown){
        smileCount++; document.getElementById("mouthCount").textContent=smileCount;
        isSmiling=true; lastSmile=0;
    }
    if(lipDist<=SMILE_THRESHOLD) isSmiling=false;
    lastSmile++;
}

// ====================
// Controles
// ====================
// ====================
// Controles estilizados
// ====================
const controlsDiv = document.createElement("div");
controlsDiv.style.position = "absolute";
controlsDiv.style.top = "10px";
controlsDiv.style.right = "10px";
controlsDiv.style.background = "rgba(30, 30, 40, 0.9)";
controlsDiv.style.padding = "15px 20px";
controlsDiv.style.borderRadius = "12px";
controlsDiv.style.color = "white";
controlsDiv.style.zIndex = 100;
controlsDiv.style.fontFamily = "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif";
controlsDiv.style.boxShadow = "0 4px 15px rgba(0,0,0,0.3)";
controlsDiv.style.display = "flex";
controlsDiv.style.flexDirection = "column";
controlsDiv.style.gap = "10px";
controlsDiv.innerHTML = `
<label style="display:flex; justify-content:space-between; align-items:center;">
  Filtro:
  <select id="filterSelect" style="margin-left:10px; padding:4px 6px; border-radius:6px; border:none; background:#444; color:white;">
    <option value="none">Ninguno</option>
    <option value="gray">Gris</option>
    <option value="blur">Blur</option>
    <option value="canny">Canny</option>
  </select>
</label>

<label>Sensibilidad Cejas:
  <input type="range" id="browSensitivity" min="0.005" max="0.03" step="0.001" value="${BROW_SENSITIVITY}"
         style="width:120px; accent:#ff7f7f; margin-left:10px;">
</label>

<label>Sensibilidad Parpadeos:
  <input type="range" id="blinkSensitivity" min="0.1" max="0.4" step="0.01" value="${EAR_THRESHOLD}"
         style="width:120px; accent:#7fffd4; margin-left:10px;">
</label>

<label>Sensibilidad Sonrisa:
  <input type="range" id="smileSensitivity" min="0.01" max="0.1" step="0.005" value="${SMILE_THRESHOLD}"
         style="width:120px; accent:#ffd700; margin-left:10px;">
</label>

<button id="resetCounters" 
        style="padding:6px 10px; border:none; border-radius:8px; background:#ff7f7f; color:white; cursor:pointer;
               font-weight:bold; transition:0.2s;">
  Reiniciar Contadores
</button>
`;

// Hover para botón
controlsDiv.querySelector("#resetCounters").addEventListener("mouseenter", e => e.target.style.background = "#44444E");
controlsDiv.querySelector("#resetCounters").addEventListener("mouseleave", e => e.target.style.background = "#000000");

document.body.appendChild(controlsDiv);

// Conexión de eventos
document.getElementById("filterSelect").addEventListener("change", e=>currentFilter=e.target.value);
document.getElementById("browSensitivity").addEventListener("input",e=>BROW_SENSITIVITY=parseFloat(e.target.value));
document.getElementById("blinkSensitivity").addEventListener("input",e=>EAR_THRESHOLD=parseFloat(e.target.value));
document.getElementById("smileSensitivity").addEventListener("input",e=>SMILE_THRESHOLD=parseFloat(e.target.value));
document.getElementById("resetCounters").addEventListener("click",()=>{
    blinkCount=browCount=smileCount=0;
    document.getElementById("eyeCount").textContent="0";
    document.getElementById("eyebrowCount").textContent="0";
    document.getElementById("mouthCount").textContent="0";
    browRest=null;
});


// ====================
// Inicialización
// ====================
async function init(){
    await navigator.mediaDevices.getUserMedia({ video: { width: video.width, height: video.height } });
    video.play();
    setupFaceMesh();
}
init();
