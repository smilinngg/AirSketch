(async function(){
  // DOM refs
  const video = document.getElementById('cam');
  const lmCanvas = document.getElementById('landmarks');
  const drawCanvas = document.getElementById('draw');
  const lmCtx = lmCanvas.getContext('2d');
  const drawCtx = drawCanvas.getContext('2d');
  const status = document.getElementById('status');
  const undoBtn = document.getElementById('undo');
  const redoBtn = document.getElementById('redo');
  const saveBtn = document.getElementById('save');
  const colorInput = document.getElementById('color');
  const particlesC = document.getElementById('particles');
  const pCtx = particlesC.getContext('2d');

  // Tutorial overlay refs
  const tutorialOverlay = document.getElementById('tutorialOverlay');
  const closeTutorialBtn = document.getElementById('closeTutorialBtn');

  // Tutorial logic
  if (sessionStorage.getItem('tutorialShown')) {
    tutorialOverlay.style.display = 'none';
  } else {
    tutorialOverlay.style.display = 'flex';
  }
  closeTutorialBtn.addEventListener('click', () => {
    tutorialOverlay.style.display = 'none';
    sessionStorage.setItem('tutorialShown', 'true');
  });

  // state
  let brushColor = colorInput.value;
  let brushSize = 5;
  let isDrawing = false;
  let currentPath = null; // { color, size, points:[] }
  let paths = [];         // array of stroke objects
  let history = [];       // snapshots of paths for undo (history[0] is initial empty)
  let redoStack = [];     // snapshots for redo (each snapshot = array of path objects)
  const MAX_HISTORY = 80;

  // pinch state
  let pinchBrushSize = brushSize;

  // set initial snapshot
  history.push(JSON.parse(JSON.stringify(paths)));

  // resize function
  function resizeAll() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    [lmCanvas, drawCanvas, particlesC].forEach(c => {
      c.width = w;
      c.height = h;
      c.style.width = w + 'px';
      c.style.height = h + 'px';
    });
    redrawAll();
  }
  window.addEventListener('resize', resizeAll);

  // particles background (simple)
  const particles = [];
  function initParticles() {
    particles.length = 0;
    const count = Math.round((window.innerWidth * window.innerHeight) / 90000);
    for (let i=0;i<count;i++){
      particles.push({
        x: Math.random()*particlesC.width,
        y: Math.random()*particlesC.height,
        r: 1 + Math.random()*2,
        vx: (Math.random()-0.5)*0.2,
        vy: (Math.random()-0.5)*0.2,
        hue: 180 + Math.random()*120
      });
    }
  }
  function stepParticles(){
    pCtx.clearRect(0,0,particlesC.width,particlesC.height);
    for (let p of particles){
      p.x += p.vx; p.y += p.vy;
      if (p.x<0) p.x = particlesC.width;
      if (p.x>particlesC.width) p.x = 0;
      if (p.y<0) p.y = particlesC.height;
      if (p.y>particlesC.height) p.y = 0;
      pCtx.beginPath();
      pCtx.fillStyle = `hsla(${p.hue},80%,60%,0.12)`;
      pCtx.arc(p.x,p.y,p.r,0,Math.PI*2);
      pCtx.fill();
    }
    requestAnimationFrame(stepParticles);
  }

  // history helpers
  function pushHistorySnapshot(){
    history.push(JSON.parse(JSON.stringify(paths)));
    if (history.length > MAX_HISTORY) history.shift();
    redoStack = [];
  }
  function undo(){
    if (history.length > 1){
      const top = history.pop();
      redoStack.push(top);
      const prev = JSON.parse(JSON.stringify(history[history.length-1]));
      paths = prev;
      redrawAll();
    }
  }
  function redo(){
    if (redoStack.length > 0){
      const snap = redoStack.pop();
      paths = JSON.parse(JSON.stringify(snap));
      history.push(JSON.parse(JSON.stringify(paths)));
      redrawAll();
    }
  }

  // clear but keep redo ability
  function clearCanvasKeepRedo(){
    redoStack.push(JSON.parse(JSON.stringify(paths)));
    paths = [];
    history.push(JSON.parse(JSON.stringify(paths)));
    if (history.length > MAX_HISTORY) history.shift();
    redrawAll();
  }

  // UI events
  colorInput.addEventListener('input', (e)=> brushColor = e.target.value);
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  saveBtn.addEventListener('click', () => {
    const snap = document.createElement('canvas');
    snap.width = drawCanvas.width; snap.height = drawCanvas.height;
    const sctx = snap.getContext('2d');
    sctx.save();
    sctx.translate(snap.width,0);
    sctx.scale(-1,1);
    sctx.drawImage(video, 0, 0, snap.width, snap.height);
    sctx.restore();
    sctx.drawImage(drawCanvas,0,0);
    const url = snap.toDataURL('image/png');
    const a = document.createElement('a'); a.href = url; a.download = 'airsketch.png'; a.click();
  });

  // redraw all strokes
  function redrawAll(){
    drawCtx.clearRect(0,0,drawCanvas.width,drawCanvas.height);
    for (const p of paths){
      drawCtx.beginPath();
      drawCtx.strokeStyle = p.color;
      drawCtx.lineWidth = p.size;
      drawCtx.lineJoin = 'round';
      drawCtx.lineCap = 'round';
      const pts = p.points;
      for (let i=0;i<pts.length;i++){
        if (i===0) drawCtx.moveTo(pts[i].x, pts[i].y);
        else drawCtx.lineTo(pts[i].x, pts[i].y);
      }
      drawCtx.stroke();
    }
    if (currentPath){
      drawCtx.beginPath();
      drawCtx.strokeStyle = currentPath.color;
      drawCtx.lineWidth = currentPath.size;
      drawCtx.lineJoin = 'round';
      drawCtx.lineCap = 'round';
      const pts = currentPath.points;
      for (let i=0;i<pts.length;i++){
        if (i===0) drawCtx.moveTo(pts[i].x, pts[i].y);
        else drawCtx.lineTo(pts[i].x, pts[i].y);
      }
      drawCtx.stroke();
    }
  }

  // smoothing helper
  function lerp(a,b,t){ return a + (b-a)*t; }

  // gesture helpers
  function fingerUp(landmarks, tip, pip){
    return landmarks[tip].y < landmarks[pip].y - 0.01;
  }
  function isIndexOnly(lm){
    return fingerUp(lm,8,6) && !fingerUp(lm,12,10) && !fingerUp(lm,16,14) && !fingerUp(lm,20,18);
  }
  function isIndexAndMiddle(lm){
    return fingerUp(lm,8,6) && fingerUp(lm,12,10) && !fingerUp(lm,16,14) && !fingerUp(lm,20,18);
  }
  function isFist(lm){
    return !fingerUp(lm,8,6) && !fingerUp(lm,12,10) && !fingerUp(lm,16,14) && !fingerUp(lm,20,18);
  }

  // drawing logic
  function finishCurrentPath(){
    if (currentPath && currentPath.points.length>0){
      paths.push(currentPath);
      pushHistorySnapshot();
    }
    currentPath = null;
    isDrawing = false;
  }

  // MediaPipe Hands setup
  const hands = new Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
  });
  hands.setOptions({
    maxNumHands: 1,
    modelComplexity: 1,
    minDetectionConfidence: 0.7,
    minTrackingConfidence: 0.7
  });

  // draw landmarks overlay
  function drawLandmarksOverlay(landmarks){
    lmCtx.clearRect(0,0,lmCanvas.width,lmCanvas.height);
    for (const lm of (landmarks? [landmarks] : [])){
      window.drawConnectors(lmCtx, lm, window.HAND_CONNECTIONS, {color: '#00f0ff', lineWidth:2});
      window.drawLandmarks(lmCtx, lm, {color: '#ff77aa', lineWidth:1});
    }
  }

  hands.onResults((results) => {
    const count = results.multiHandLandmarks ? results.multiHandLandmarks.length : 0;
    status.textContent = count ? `Hands: ${count}` : 'No hands detected — show your hand';

    if (results.multiHandLandmarks && results.multiHandLandmarks.length > 0){
      drawLandmarksOverlay(results.multiHandLandmarks[0]);
    } else {
      lmCtx.clearRect(0,0,lmCanvas.width,lmCanvas.height);
    }

    if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0){
      if (isDrawing) finishCurrentPath();
      return;
    }

    const lm = results.multiHandLandmarks[0];

    // Gesture: Clear canvas on fist
    if (isFist(lm)){
      clearCanvasKeepRedo();
      return;
    }
    // Gesture: Pause drawing on index+middle finger
    if (isIndexAndMiddle(lm)){
      if (isDrawing) finishCurrentPath();
      return;
    }

    // --- Pinch gesture to change brush size ---
    const thumbTip = lm[4];
    const indexTip = lm[8];
    const dx = thumbTip.x - indexTip.x;
    const dy = thumbTip.y - indexTip.y;
    const pinchDist = Math.sqrt(dx*dx + dy*dy);

    // Map pinch distance to brush size (5 to 50)
    const minDist = 0.02;
    const maxDist = 0.15;
    const minSize = 5;
    const maxSize = 50;

    let mappedBrushSize = ((pinchDist - minDist) / (maxDist - minDist)) * (maxSize - minSize) + minSize;
    mappedBrushSize = Math.min(Math.max(mappedBrushSize, minSize), maxSize);

    // Smooth brush size changes (lerp)
    pinchBrushSize = lerp(pinchBrushSize, mappedBrushSize, 0.3);
    brushSize = pinchBrushSize;

    // Gesture: Draw only if index finger only is up
    if (isIndexOnly(lm)){
      const tip = lm[8];
      const nx = tip.x, ny = tip.y;
      const px = drawCanvas.width - nx * drawCanvas.width; // mirror horizontally
      const py = ny * drawCanvas.height;
      if (!isDrawing){
        currentPath = { color: brushColor, size: brushSize, points: [] };
        isDrawing = true;
      }

      const pts = currentPath.points;
      if (pts.length === 0){
        pts.push({x:px, y:py});
      } else {
        const last = pts[pts.length-1];
        const nxX = lerp(last.x, px, 0.6);
        const nxY = lerp(last.y, py, 0.6);
        pts.push({x:nxX, y:nxY});
      }

      if (currentPath.points.length >= 2){
        const a = currentPath.points[currentPath.points.length-2];
        const b = currentPath.points[currentPath.points.length-1];
        drawCtx.beginPath();
        drawCtx.lineJoin = 'round';
        drawCtx.lineCap = 'round';
        drawCtx.strokeStyle = currentPath.color;
        drawCtx.lineWidth = currentPath.size;
        drawCtx.moveTo(a.x, a.y);
        drawCtx.lineTo(b.x, b.y);
        drawCtx.stroke();
      }
    } else {
      if (isDrawing) finishCurrentPath();
    }
  });

  // start camera
  try {
    const camera = new Camera(video, {
      onFrame: async () => {
        await hands.send({image: video});
      },
      width: 1280,
      height: 720
    });
    await camera.start();
    resizeAll();
    initParticles();
    stepParticles();
    status.textContent = 'Camera started • Show index finger to draw';
  } catch (err) {
    console.error('Camera init failed', err);
    status.textContent = 'Camera error — allow camera & run via http(s)';
  }
})();
