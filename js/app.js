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
// Thresholds iniciales
// ====================
let EAR_THRESHOLD = 0.22;      // parpadeos
let SMILE_THRESHOLD = 0.03;    // labios
let BROW_SENSITIVITY = 0.015;  // movimiento cejas

// ====================
// Inicializar cámara
// ====================
async function initCamera() {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: video.width, height: video.height } });
    video.srcObject = stream;
    await video.play();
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
// Cejas: detectar cualquier movimiento vertical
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
        browRest=dist; // actualizar reposo
    }
}

// ====================
// Configurar MediaPipe FaceMesh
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
function onResults(results){
    if(!results.multiFaceLandmarks) return;
    const landmarks = results.multiFaceLandmarks[0];
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(video,0,0,canvas.width,canvas.height);

    // --- Rectángulo cara ---
    const xs = landmarks.map(p=>p.x), ys = landmarks.map(p=>p.y);
    const minX=Math.min(...xs)*canvas.width, maxX=Math.max(...xs)*canvas.width;
    const minY=Math.min(...ys)*canvas.height, maxY=Math.max(...ys)*canvas.height;
    ctx.strokeStyle="green"; ctx.lineWidth=2;
    ctx.strokeRect(minX,minY,maxX-minX,maxY-minY);

    // --- Parpadeos ---
    const leftEye=[33,160,158,133,153,144];
    const rightEye=[362,385,387,263,373,380];
    const ear = (computeEAR(landmarks,leftEye)+computeEAR(landmarks,rightEye))/2;
    if(ear<EAR_THRESHOLD && !isBlinking) isBlinking=true;
    else if(ear>=EAR_THRESHOLD && isBlinking && lastBlink>=blinkCooldown){
        blinkCount++; document.getElementById("eyeCount").textContent=blinkCount;
        isBlinking=false; lastBlink=0;
    }
    lastBlink++;

    // --- Cejas ---
    drawLine(leftBrowPoints,landmarks,"magenta");
    drawLine(rightBrowPoints,landmarks,"magenta");
    detectBrow(landmarks);

    // --- Sonrisa ---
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
const controlsDiv = document.createElement("div");
controlsDiv.style.position="absolute";
controlsDiv.style.top="10px";
controlsDiv.style.right="10px";
controlsDiv.style.background="rgba(0,0,0,0.7)";
controlsDiv.style.padding="10px";
controlsDiv.style.borderRadius="5px";
controlsDiv.style.color="white";
controlsDiv.style.zIndex=100;
controlsDiv.innerHTML=`
<label>Sensibilidad Cejas: <input type="range" id="browSensitivity" min="0.005" max="0.03" step="0.001" value="${BROW_SENSITIVITY}"></label><br>
<label>Sensibilidad Parpadeos: <input type="range" id="blinkSensitivity" min="0.1" max="0.4" step="0.01" value="${EAR_THRESHOLD}"></label><br>
<label>Sensibilidad Sonrisa: <input type="range" id="smileSensitivity" min="0.01" max="0.1" step="0.005" value="${SMILE_THRESHOLD}"></label><br>
<button id="resetCounters" class="btn btn-outline-light btn-sm mt-2">Reiniciar Contadores</button>
`;
document.body.appendChild(controlsDiv);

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
    await initCamera();
    setupFaceMesh();
}
init();
