let gameState = 'START';
let backgrounds = [];
let currentBg = 0;
let transitionX = 0;
// Background scroll speed (pixels per frame). Reduced to ~0.5 for a slower flow.
const TRANSITION_SPEED = 0.5;
// Packedness tuning for overlap-based game-over
const PACKED_CHECK_INTERVAL = 250; // ms between overlap checks
const PACKED_MIN_COUNT = 90; // don't check until enough dummies (was 60, now 90 to allow ~30 more)
const PACKED_AVG_COVER_THRESHOLD = 0.60; // average fraction overlapped (allow ~1.9x more packing vs 0.30)
const PACKED_HEAVY_COVER_THRESHOLD = 0.75; // heavy coverage threshold higher
const PACKED_HEAVY_SHARE = 0.60; // more dummies must be heavily covered
const PACKED_GRACE_MS = 1800; // slightly longer grace so piles can settle
const PACKED_MAX_SPEED = 2.0; // px/frame: ignore fast-moving (not-settled) dummies
let lastPackedCheckTime = 0;
// Spawn-room estimation constants ("visible gap" heuristic)
const SPAWN_MIN_RADIUS = 18; // smaller min to accept tighter gaps
const SPAWN_BAND_MARGIN_Y = 30; // allow band closer to ceiling
const SPAWN_BAND_CLEAR = 1; // minimal clearance
const SPAWN_MARGIN_X = 70; // sample closer to edges
const SPAWN_SAMPLES = 16; // slightly denser sampling

// Static-ceiling tightening
const CEILING_STATIC_TIGHTEN_MS = 6000; // after 6s of no ceiling movement, tighten packedness
const STATIC_PACKED_MIN_COUNT = 70; // evaluate earlier when static (was 40, now 70)
const STATIC_AVG_COVER_THRESHOLD = 0.45; // lower than normal to end sooner when static
const STATIC_HEAVY_SHARE = 0.50; // lower than normal
let lastCeilingChangeTime = 0; // updated on ceiling animations start/end

let logoImg;
let iconImg;
let refreshImg;
let homeImg;
let dummyImgs = []; // Array of 5 dummy visual variants
let moreButtonImg;
let lessButtonImg;
let ceilingImg;
let helpPopupImg; // Help popup SVG
let helpOkImg; // OK icon for help popup
let helpOkImgWhite; // White hover variant for help OK icon
let addDummyImg; // Add dummy icon SVG
let popupBlankImg; // Background frame for create-dummy popup
let instructionImg; // Instruction text SVG
let helpPopupEl = null; // DOM-based SVG element for crisp rendering
let helpOkEl = null; // DOM OK button overlay for help popup

// Fade animation
let fadeStartTime = 0;
let opacity = 255;
let refreshOpacity = 0; // For refresh icon fade-in
let refreshFadeStartTime = 0;

// Instruction text animation (only on START → PLAY transition)
let showInstructions = false;
let instructionStartTime = 0;
let instructionOpacity = 0;

// Physics engine variables
let engine;
let world;
let dummies = [];
let floor, leftWall, rightWall, ceiling;
let ceilingY = -300; // Start above the screen
let ceilingTargetY = 25; // Target position for ceiling - goes all the way down in one motion
let ceilingStartY = -300; // Start position (above screen)
let ceilingAnimationStart = 0; // When ceiling animation started
let ceilingAnimating = false; // Is ceiling currently animating
let ceilingAnimationType = 'entry'; // 'entry' for initial slide, 'drop' for LESS button
let pendingSweepAfterCeiling = false; // If true, sweep when ceiling animation finishes
let isSweeping = false;
let bloodParticles = [];
let nextDummyId = 0;
let isMouseDragging = false;
let lastSpawnTime = 0;
let spawnAfterReset = false; // flag to spawn one random dummy after a reset/refresh
let mConstraint;
let isDragSpawning = false; // Track if we're drag-spawning (clicked empty space)
let goHomeAfterSweep = false; // If true, navigate home after sweep completes
let isHelpOpen = false; // Help popup visibility
let lastOkRect = null; // OK button rect cached for click detection
let lastPopupRect = null; // Popup rect cached for outside-click detection
// Sweep phases
let waitingForBloodClear = false; // After sweep trigger, wait for particles to finish
let bloodClearedAt = 0; // Timestamp when blood reached zero
let risingAfterSweep = false; // True while the ceiling is animating back up post-sweep

// Add Dummy popup state and elements
let isAddDummyOpen = false;
let nameInputEl = null;
let ageInputEl = null;
let occInputEl = null;
let addOkBtnEl = null;
let lastAddPopupRect = null; // position/size cache for inputs
let pendingCustomDummy = null; // traits to spawn after transitioning to PLAY
// Suppress canvas clicks after interacting with popup controls to avoid fall-through spawns
let suppressCanvasClickUntil = 0;



// Tooltip state
let hoveredIcon = null; // Which icon is being hovered: 'question', 'home', 'refresh', 'addDummy', or null

// Ensure the help overlay appears above DOM elements like the start button
function updateHelpOverlayLayering() {
  const cnv = document.getElementById('defaultCanvas0');
  const startBtn = document.getElementById('startBtn');
  if (isHelpOpen) {
    if (cnv) {
      cnv.style.position = 'relative';
      cnv.style.zIndex = '1000'; // canvas above start button while popup is open
    }
    if (startBtn) {
      startBtn.style.zIndex = '100'; // ensure it's below the canvas/popup but above background
      startBtn.style.pointerEvents = 'none'; // block clicks under modal
    }
    // Create and show crisp DOM SVG overlay for the help popup
    if (!helpPopupEl) {
      try {
        helpPopupEl = document.createElement('img');
        helpPopupEl.src = 'libraries/assets/newabout.svg';
        helpPopupEl.alt = 'About';
        helpPopupEl.style.position = 'fixed';
        helpPopupEl.style.top = '50%';
        helpPopupEl.style.left = '50%';
        helpPopupEl.style.transform = 'translate(-50%, -50%)';
        helpPopupEl.style.maxWidth = '80vw';
        helpPopupEl.style.maxHeight = '80vh';
        helpPopupEl.style.width = 'auto';
        helpPopupEl.style.height = 'auto';
        helpPopupEl.style.zIndex = '2000'; // above canvas
        helpPopupEl.style.pointerEvents = 'none'; // let clicks pass through to canvas handlers
        helpPopupEl.style.imageRendering = 'auto';
        document.body.appendChild(helpPopupEl);
      } catch (e) {
        console.warn('Failed to create DOM SVG help popup:', e);
      }
    }
    // Create OK button overlay and attach close behavior
    if (!helpOkEl) {
      try {
        helpOkEl = document.createElement('img');
        helpOkEl.src = 'libraries/assets/OK.svg';
        helpOkEl.alt = 'OK';
        helpOkEl.style.position = 'fixed';
        helpOkEl.style.zIndex = '2100'; // above popup image
        helpOkEl.style.cursor = 'pointer';
        helpOkEl.style.pointerEvents = 'auto';
        helpOkEl.style.transition = 'filter 120ms ease';
        // Initial center; will be positioned precisely in draw loop based on popup rect
        helpOkEl.style.left = '50%';
        helpOkEl.style.top = '60%';
        helpOkEl.style.transform = 'translate(-50%, -50%)';
        document.body.appendChild(helpOkEl);
        // Hover to white effect
        helpOkEl.addEventListener('mouseenter', () => {
          helpOkEl.style.filter = 'invert(1) brightness(2)';
        });
        helpOkEl.addEventListener('mouseleave', () => {
          helpOkEl.style.filter = 'none';
        });
        helpOkEl.addEventListener('click', (evt) => {
          try { evt.stopPropagation(); evt.preventDefault(); } catch {}
          isHelpOpen = false;
          updateHelpOverlayLayering();
        });
      } catch (e) {
        console.warn('Failed to create DOM OK overlay:', e);
      }
    }
  } else {
    if (cnv) {
      cnv.style.zIndex = '0'; // base layer, background on canvas under start
    }
    if (startBtn) {
      startBtn.style.pointerEvents = 'auto';
      startBtn.style.zIndex = '1000'; // keep start button above background when no popup
    }
    // Remove DOM SVG overlay if present
    if (helpPopupEl && helpPopupEl.parentNode) {
      try {
        helpPopupEl.parentNode.removeChild(helpPopupEl);
      } catch {}
      helpPopupEl = null;
    }
    if (helpOkEl && helpOkEl.parentNode) {
      try {
        helpOkEl.parentNode.removeChild(helpOkEl);
      } catch {}
      helpOkEl = null;
    }
  }
}

// Per-round squish variability so rounds don't end at the same point
let squishSpaceThreshold = 150; // space (in px) between spike tips and floor to trigger death
function setNewSquishThreshold() {
  // Vary between 110 and 190px to make end points feel different per round
  squishSpaceThreshold = Math.floor(110 + Math.random() * 80);
  console.log('New squishSpaceThreshold set to', squishSpaceThreshold);
}

// Collision helper for ceiling (line). Uses image height if loaded, else 30px default.
function getCeilingCollisionY(y = ceilingY) {
  const h = (ceilingImg && ceilingImg.height) ? ceilingImg.height : 30;
  // Use middle of visual as collision point
  return y + (h / 2);
}

// Dummy Society traits (loaded from text file)
let traitLines = null;
let NAME_LIST = [];
let AGE_LIST = [];
let OCC_LIST = [];
let usedTraitCombos = new Set(); // Tracks unique combinations within a run

// Easing function for smooth animations
function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

// Easing with bounce for ceiling drops (like a heavy compressor)
function easeOutBounce(t) {
  if (t < 0.5) {
    // First half: smooth descent
    return easeOutCubic(t * 2) * 0.5;
  } else if (t < 0.85) {
    // Quick drop to position
    return 0.5 + (t - 0.5) / 0.35 * 0.52;
  } else {
    // Small bounce/vibration at the end
    let bounceT = (t - 0.85) / 0.15;
    let bounce = Math.sin(bounceT * Math.PI * 2) * 0.02 * (1 - bounceT);
    return 1.02 + bounce;
  }
}

// Responsive scaling factor based on screen size (baseline: 1920x1080)
let uiScale = 1;
let eyeScale = 1;
let dummyScale = 1; // Scale for dummy size based on screen dimensions
let logoWidth = null;
let logoHeight = null;
let logoCalculated = false;
let logoLocked = false; // Additional flag to prevent any recalculation

// Icon placement - will be calculated responsively in setup()
let ICON_X, ICON_Y, ICON_MAX_W, ICON_SPACING, HOME_X, HOME_MAX_W;
let REFRESH_X, REFRESH_MAX_W, ADD_MAX_W, ADD_SPACING, QUESTION_Y_OFFSET;

function preload() {
  // Load the three background images
  for (let i = 1; i <= 3; i++) {
    backgrounds.push(loadImage(`libraries/assets/background${i}.png`));
  }
  // Load the logo
  logoImg = loadImage('libraries/assets/logo.svg',
    // Success callback
    () => {
      console.log('Logo loaded successfully');
      // Logo dimensions will be calculated in setup() after canvas is ready
    },
    // Error callback
    () => console.log('Error loading logo'));

  // Load the top-left icon (question mark) and force to white
  iconImg = loadImage('libraries/assets/niquestion.svg',
    () => {
      console.log('Icon loaded successfully');
      makeImageWhite(iconImg);
    },
    () => console.log('Error loading icon'));
  
  // Load the refresh icon and force to white
  refreshImg = loadImage('libraries/assets/nirefresh.svg',
    () => {
      console.log('Refresh icon loaded successfully');
      makeImageWhite(refreshImg);
    },
    () => console.log('Error loading refresh icon'));
  
  // Load the home icon and force to white
  homeImg = loadImage('libraries/assets/nihome.svg',
    () => {
      console.log('Home icon loaded successfully');
      makeImageWhite(homeImg);
    },
    () => console.log('Error loading home icon'));
  
  // Load all 14 new gender variant dummy assets
  const dummyFileNames = [
    'newgend1.svg', 'newgend2.svg', 'newgend3.svg', 'newgend4.svg', 'newgend5.svg',
    'newgend6.svg', 'newgend7.svg', 'newgend8.svg', 'newgend9.svg', 'newgend10.svg',
    'newgend11.svg', 'newgend12.svg', 'newgend13.svg', 'newgend14.svg'
  ];
  for (let i = 0; i < dummyFileNames.length; i++) {
    dummyImgs.push(loadImage(`libraries/assets/DUMMIES/${dummyFileNames[i]}`,
      () => console.log(`Dummy variant ${i + 1} (${dummyFileNames[i]}) loaded successfully`),
      () => console.log(`Error loading dummy variant ${i + 1} (${dummyFileNames[i]})`)));
  }
  
  // Updated to new generative-style buttons (same size/placement)
  moreButtonImg = loadImage('libraries/assets/NEWGENMORE.svg',
    () => console.log('More button loaded successfully'),
    () => console.log('Error loading more button'));
  
  lessButtonImg = loadImage('libraries/assets/NEWGENLESS.svg',
    () => console.log('Less button loaded successfully'),
    () => console.log('Error loading less button'));
  
  ceilingImg = loadImage('libraries/assets/Squigglyline.svg',
    () => console.log('Ceiling line loaded successfully'),
    () => console.log('Error loading ceiling line'));

  // Load help popup (question mark popup)
  helpPopupImg = loadImage('libraries/assets/newabout.svg',
    () => console.log('Help popup loaded successfully'),
    () => console.log('Error loading help popup'));

  // Load OK icon for help popup
  helpOkImg = loadImage('libraries/assets/OK.svg',
    () => {
      console.log('Help OK icon loaded successfully');
      // Prepare a white hover variant
      try {
        helpOkImgWhite = helpOkImg.get();
        makeImageWhite(helpOkImgWhite);
      } catch (e) { console.warn('Failed to prepare white OK icon', e); }
    },
    () => console.log('Error loading Help OK icon'));

  // Load add dummy icon and force to white
  addDummyImg = loadImage('libraries/assets/niadddummy.svg',
    () => {
      console.log('Add dummy icon loaded successfully');
      makeImageWhite(addDummyImg);
    },
    () => console.log('Error loading add dummy icon'));

  // Load create-dummy popup background frame
  popupBlankImg = loadImage('libraries/assets/popupblank.svg',
    () => console.log('Create-dummy frame loaded successfully'),
    () => console.log('Error loading create-dummy frame'));

  // Load instruction text
  instructionImg = loadImage('libraries/assets/instructionstet.svg',
    () => console.log('Instruction text loaded successfully'),
    () => console.log('Error loading instruction text'));

  // Load trait lists
  loadStrings('libraries/assets/dummy_society_lists_remixed.txt',
    (lines) => {
      parseTraitLists(lines);
      console.log('Trait lists loaded:', NAME_LIST.length, 'names,', AGE_LIST.length, 'ages,', OCC_LIST.length, 'occupations');
    },
    () => console.log('Error loading trait lists'));
}

function calculateResponsiveUI() {
  // Calculate scaling factor based on screen width (baseline: 1920px for UI elements)
  const newUiScale = Math.min(width / 1920, height / 1080);
  uiScale = Math.max(0.8, Math.min(newUiScale, 1.5)); // Clamp between 0.8x and 1.5x
  
  // Calculate eye and logo scales
  eyeScale = Math.min(width / 1920, height / 1080) * 1.5;
  
  // Calculate dummy scale based on actual browser window dimensions
  // Baseline: laptop window 885x731 (34.5x21.5cm physical) = 1.0x
  // iMac window 2005x1353 (59.5x33.5cm physical) = ~1.6x for consistent physical size
  dummyScale = Math.min(width / 885, height / 731);
  
  // Logo: ABSOLUTELY FIXED - calculate once and NEVER TOUCH AGAIN
  if (logoImg && logoImg.width > 0 && logoWidth === null) {
    logoWidth = 750; // Increased from 500 to 750 (150% larger)
    logoHeight = 750 * (logoImg.height / logoImg.width); // Calculate once
    logoLocked = true;
    console.log('Logo size PERMANENTLY LOCKED:', logoWidth, logoHeight);
  }
  
  // Recalculate icon placement with scaling
  ICON_X = (51 - 15 - 8) * uiScale;
  ICON_Y = (41 - 15 - 4 - 2 - 2) * uiScale;
  ICON_MAX_W = 48 * uiScale;
  ICON_SPACING = (22 - 2) * uiScale;
  HOME_X = ICON_X + ICON_MAX_W + ICON_SPACING;
  HOME_MAX_W = 48 * 1.1 * uiScale;
  REFRESH_X = (51 - 15 - 50 + 30 + 13) * uiScale;
  REFRESH_MAX_W = 48 * uiScale;
  ADD_MAX_W = 48 * 1.3 * 0.94 * uiScale;
  ADD_SPACING = 18 * uiScale;
  QUESTION_Y_OFFSET = -3 * uiScale;
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  // Calculate responsive UI scaling
  calculateResponsiveUI();
  // Initial setup for the eye components
  setupEyes();
  // Initialize physics engine
  setupPhysics();

  // Parse trait lists if available
  if (traitLines && traitLines.length) {
    parseTraitLists(traitLines);
    console.log('Parsed traits:', NAME_LIST.length, AGE_LIST.length, OCC_LIST.length);
  } else {
    console.log('Trait lines not available at setup; traits popups will be disabled until available.');
  }

  // Safety: if icons already loaded by here, ensure they're white
  if (iconImg && iconImg.width > 0) makeImageWhite(iconImg);
  if (homeImg && homeImg.width > 0) makeImageWhite(homeImg);
  if (refreshImg && refreshImg.width > 0) makeImageWhite(refreshImg);

  // Merge any custom traits from localStorage
  mergeCustomTraitsFromStorage();
}

function setupPhysics() {
  // Check if Matter.js is loaded
  if (typeof Matter === 'undefined') {
    console.error('Matter.js is not loaded!');
    return;
  }
  
  console.log('Setting up physics engine...');
  
  // Create Matter.js engine
  engine = Matter.Engine.create({
    constraintIterations: 4,
    positionIterations: 8,
    velocityIterations: 6
  });
  world = engine.world;
  // Slightly stronger gravity for snappier motion
  engine.world.gravity.y = 1.4;
  
  console.log('Physics engine created:', engine);
  
  // Create boundaries
  floor = Matter.Bodies.rectangle(width / 2, height + 25, width * 2, 50, { 
    isStatic: true,
    friction: 0.8,
    restitution: 0.1
  });
  leftWall = Matter.Bodies.rectangle(-50, height / 2, 100, height * 2, { isStatic: true });
  rightWall = Matter.Bodies.rectangle(width + 50, height / 2, 100, height * 2, { isStatic: true });
  ceiling = Matter.Bodies.rectangle(width / 2, ceilingY, width * 2, 4, { 
    isStatic: true,
    restitution: 0,
    friction: 0.3,
    slop: 0.5
  });
  
  Matter.World.add(world, [floor, leftWall, rightWall, ceiling]);
  
  console.log('Boundaries added to world');
  
  // Create mouse constraint for dragging
  let canvasMouse = Matter.Mouse.create(canvas);
  canvasMouse.pixelRatio = pixelDensity();
  mConstraint = Matter.MouseConstraint.create(engine, {
    mouse: canvasMouse,
    constraint: {
      stiffness: 0.2,
      render: { visible: false }
    }
  });
  Matter.World.add(world, mConstraint);
  
  console.log('Physics setup complete. Engine:', !!engine, 'World:', !!world);
}

// Merge custom traits persisted in localStorage into in-memory lists
function mergeCustomTraitsFromStorage() {
  try {
    const raw = localStorage.getItem('customTraits');
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return;
    for (const t of arr) {
      if (t && typeof t === 'object') {
        if (t.name && !NAME_LIST.includes(t.name)) NAME_LIST.push(t.name);
        if (t.age && !AGE_LIST.includes(t.age)) AGE_LIST.push(t.age);
        if (t.occupation && !OCC_LIST.includes(t.occupation)) OCC_LIST.push(t.occupation);
      }
    }
    console.log('Merged custom traits:', arr.length);
  } catch (e) {
    console.warn('Failed to merge custom traits', e);
  }
}

// Utility: convert an image's non-transparent pixels to white (preserve alpha)
function makeImageWhite(img) {
  try {
    img.loadPixels();
    const d = pixelDensity();
    const w = img.width * d;
    const h = img.height * d;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = 4 * (y * w + x);
        // r,g,b,a
        const a = img.pixels[idx + 3];
        if (a !== 0) {
          img.pixels[idx + 0] = 255;
          img.pixels[idx + 1] = 255;
          img.pixels[idx + 2] = 255;
          // keep alpha as-is
        }
      }
    }
    img.updatePixels();
  } catch (e) {
    console.log('Failed to whiten image', e);
  }
}

// ----------------------
// Trait parsing utilities
// ----------------------
function parseTraitLists(lines) {
  NAME_LIST = [];
  AGE_LIST = [];
  OCC_LIST = [];

  let section = null; // 'names' | 'ages' | 'occupations'
  for (let raw of lines) {
    let line = (raw || '').trim();
    if (!line) continue;
    if (line.toUpperCase().startsWith('NAMES')) { section = 'names'; continue; }
    if (line.toUpperCase().startsWith('AGES')) { section = 'ages'; continue; }
    if (line.toUpperCase().startsWith('OCCUPATIONS')) { section = 'occupations'; continue; }
    if (line.endsWith(':')) continue; // skip any header variants

    if (section === 'names') {
      NAME_LIST.push(line);
    } else if (section === 'ages') {
      // Keep as string for display (no units)
      AGE_LIST.push(line);
    } else if (section === 'occupations') {
      OCC_LIST.push(line);
    }
  }
}

function getUniqueTraitCombo() {
  if (!NAME_LIST.length || !AGE_LIST.length || !OCC_LIST.length) return null;

  // Try random sampling first
  for (let attempts = 0; attempts < 1000; attempts++) {
    const name = NAME_LIST[Math.floor(Math.random() * NAME_LIST.length)];
    const age = AGE_LIST[Math.floor(Math.random() * AGE_LIST.length)];
    const occupation = OCC_LIST[Math.floor(Math.random() * OCC_LIST.length)];
    const key = name + '|' + age + '|' + occupation;
    if (!usedTraitCombos.has(key)) {
      usedTraitCombos.add(key);
      return { name, age, occupation };
    }
  }

  // Fallback exhaustive search (should almost never happen)
  for (let i = 0; i < NAME_LIST.length; i++) {
    for (let j = 0; j < AGE_LIST.length; j++) {
      for (let k = 0; k < OCC_LIST.length; k++) {
        const name = NAME_LIST[i];
        const age = AGE_LIST[j];
        const occupation = OCC_LIST[k];
        const key = name + '|' + age + '|' + occupation;
        if (!usedTraitCombos.has(key)) {
          usedTraitCombos.add(key);
          return { name, age, occupation };
        }
      }
    }
  }
  return null;
}

// Two-eye system (left and right) based on the TSX logic
const eyeWidth = 204;
const eyeHeight = 240;
const pupilSize = 76;
// Corner radius for rounded-rect eye shape. Increase for softer, more semi-oval corners.
const EYE_CORNER_RADIUS = 110;

let eyes = [];

function createEye(defaultOffset, color, width, height) {
  return {
    center: { x: 0, y: 0 },
    default: { x: defaultOffset.x, y: defaultOffset.y },
    target: { x: defaultOffset.x, y: defaultOffset.y },
    pos: { x: defaultOffset.x, y: defaultOffset.y },
    color: color,
    width: width,
    height: height,
    gfx: null,
    isResetting: false,
    resetUntil: 0,
    wasTracking: false,
  };
}

function setupEyes() {
  // Use pre-calculated eye scale (no recalculation)
  const scaledEyeWidth = eyeWidth * eyeScale;
  const scaledEyeHeight = eyeHeight * eyeScale;
  
  // Position eyes so they overlap by a fixed amount (left on top)
  const overlap = 40 * eyeScale;
  const separation = scaledEyeWidth - overlap;
  const cx = width / 2;
  const cy = height / 2;

  eyes = [];
  // left eye default offset matches TSX left: { x: -20, y: -20 }
  eyes.push(createEye({ x: -20 * eyeScale, y: -20 * eyeScale }, '#fbf0dc', scaledEyeWidth, scaledEyeHeight));
  // right eye default offset matches TSX right: { x: 33, y: 33 }
  eyes.push(createEye({ x: 33 * eyeScale, y: 33 * eyeScale }, '#ede2c8', scaledEyeWidth, scaledEyeHeight));

  // Set centers so distance between centers = separation
  eyes[0].center.x = cx - separation / 2;
  eyes[0].center.y = cy;
  eyes[1].center.x = cx + separation / 2;
  eyes[1].center.y = cy;

  // Initialize positions
  for (let e of eyes) {
    e.pos.x = e.default.x;
    e.pos.y = e.default.y;
    e.target.x = e.default.x;
    e.target.y = e.default.y;
    // create an offscreen graphics buffer for each eye so we can clip the pupil inside the eye shape
    e.gfx = createGraphics(e.width, e.height);
    e.gfx.pixelDensity(1);
  }
}

function updateEyes() {
  const canvasCenterX = width / 2;
  const canvasCenterY = height / 2;
  const dxFromCenter = mouseX - canvasCenterX;
  const dyFromCenter = mouseY - canvasCenterY;
  const distanceFromCenter = Math.sqrt(dxFromCenter * dxFromCenter + dyFromCenter * dyFromCenter);

  for (let e of eyes) {
    if (distanceFromCenter > 420) {
      if (e.wasTracking) {
        e.isResetting = true;
        e.resetUntil = millis() + 1000;
      }
      e.wasTracking = false;
      e.target.x = e.default.x;
      e.target.y = e.default.y;
    } else {
      e.wasTracking = true;

      const dx = mouseX - e.center.x;
      const dy = mouseY - e.center.y;
      const distance = Math.sqrt(dx * dx + dy * dy);

      // Exact movement constraints as specified
      const maxMovementX = 102 - 38 - 5; // 59px horizontal
      const maxMovementY = 120 - 38 - 5; // 77px vertical

      if (distance < 1) {
        e.target.x = e.default.x;
        e.target.y = e.default.y;
      } else {
        // Normalize direction
        let nx = dx / distance;
        let ny = dy / distance;
        
        // Apply initial movement with max constraints
        let moveX = Math.min(distance, maxMovementX) * nx;
        let moveY = Math.min(distance, maxMovementY) * ny;
        
        // Add default offset
        let finalX = moveX + e.default.x;
        let finalY = moveY + e.default.y;
        
        // Apply elliptical boundary constraint
        let normalizedX = (finalX - e.default.x) / maxMovementX;
        let normalizedY = (finalY - e.default.y) / maxMovementY;
        
        if (normalizedX * normalizedX + normalizedY * normalizedY > 1) {
          let scale = 1 / Math.sqrt(normalizedX * normalizedX + normalizedY * normalizedY);
          finalX = e.default.x + (finalX - e.default.x) * scale;
          finalY = e.default.y + (finalY - e.default.y) * scale;
        }
        
        // Special constraint for right eye's downward movement
        if (eyes.indexOf(e) === 1) { // This is the right eye
          // Only constrain downward movement (positive Y)
          if (finalY > e.default.y) {
            // Scale down the movement when going downward
            const downwardAmount = finalY - e.default.y;
            const scaledDownward = downwardAmount * 0.80; // Reduces downward movement by about 15 pixels
            finalY = e.default.y + scaledDownward;
          }
        }
        
        e.target.x = finalX;
        e.target.y = finalY;
      }
    }

    if (e.isResetting && millis() > e.resetUntil) {
      e.isResetting = false;
    }

    const t = e.isResetting ? 0.25 : 0.12;
    e.pos.x = lerp(e.pos.x, e.target.x, t);
    e.pos.y = lerp(e.pos.y, e.target.y, t);
  }
}

// Draw a more angular/rounded-polygon eye instead of a perfect ellipse
function drawEyeShape(cx, cy, w, h, fillColor) {
  // For a rounded-full look (matches border-radius: 9999px), draw an ellipse
  push();
  translate(cx, cy);
  noStroke();
  fill(fillColor);
  // Draw ellipse using exact dimensions to match CSS width/height
  ellipse(0, 0, w, h);
  pop();
}

function drawEyes() {
  // For clipping pupils inside the eye shape we draw each eye into an offscreen graphics buffer
  // then blit that buffer to the main canvas. Draw right eye first, then left eye on top.

  // Helper to render one eye into its gfx buffer
  function renderEyeToGfx(e) {
    const g = e.gfx;
    const w = e.width;
    const h = e.height;
    g.clear();

    // Scale corner radius and pupil size based on eye scale
    const eyeScale = w / eyeWidth;
    const cornerRadius = EYE_CORNER_RADIUS * eyeScale;
    const scaledPupilSize = pupilSize * eyeScale;
    
    // Draw eye background with rounded corners
    g.noStroke();
    g.fill(e.color);
    g.rectMode(CENTER);
    g.rect(w / 2, h / 2, w, h, cornerRadius);

    // Create clipping path that exactly matches the eye shape
    const ctx = g.drawingContext;
    ctx.save();
    
    // Create path starting at 0,0 for exact shape match
    ctx.beginPath();
    // Make sure to match the exact rect() shape used above
    ctx.roundRect(0, 0, w, h, cornerRadius);
    ctx.clip();
    ctx.clip();

    // Draw pupil inside the clipped region
    g.fill(0);
    g.noStroke();
    g.ellipse(w/2 + e.pos.x, h/2 + e.pos.y, scaledPupilSize, scaledPupilSize);
    
    // Restore the context
    ctx.restore();

    ctx.restore();
  }

  if (eyes.length >= 2) {
    const right = eyes[1];
    const left = eyes[0];

    // Render and draw right eye (below)
    renderEyeToGfx(right);
    image(right.gfx, right.center.x - right.width / 2, right.center.y - right.height / 2);

    // Render and draw left eye (on top)
    renderEyeToGfx(left);
    image(left.gfx, left.center.x - left.width / 2, left.center.y - left.height / 2);
  } else {
    for (let e of eyes) {
      renderEyeToGfx(e);
      image(e.gfx, e.center.x - e.width / 2, e.center.y - e.height / 2);
    }
  }
}

function drawStartScreen() {
  // Reset tooltip hover state each frame
  hoveredIcon = null;
  
  // Draw background
  drawBackgrounds();
  
  // Draw the eyes only in start screen
  drawEyes();
  
  // Apply white particles first (so logo and icons appear on top)
  drawTopBlurAndNoise();
  
  // Draw the logo above the eyes if it's loaded (on top of particles)
  if (logoImg && logoImg.width > 0 && logoWidth !== null && logoLocked) {
    // Fixed size, centered horizontally, positioned at 20% from top
    const x = width / 2 - logoWidth / 2;
    const y = height * 0.2 - logoHeight / 2;
    image(logoImg, x, y, logoWidth, logoHeight);
  }
  
  // Draw top-left icon if available (preserve aspect ratio)
  if (iconImg && iconImg.width > 0) {
    const iconW = ICON_MAX_W; // px width to fit
    const aspect = iconImg.height / iconImg.width;
    const iconH = iconW * aspect;
    const qY = ICON_Y + QUESTION_Y_OFFSET;
    image(iconImg, ICON_X, qY, iconW, iconH);
    // Check hover for tooltip
    if (mouseX >= ICON_X && mouseX <= ICON_X + iconW && mouseY >= qY && mouseY <= qY + iconH) {
      hoveredIcon = 'question';
      drawTooltip(ICON_X, qY, iconW, iconH);
    }
  }

  // Draw add-dummy icon at top-right (preserve aspect ratio)
  if (addDummyImg && addDummyImg.width > 0) {
    const addW = ADD_MAX_W;
    const addAspect = addDummyImg.height / addDummyImg.width;
    const addH = addW * addAspect;
    const addX = width - REFRESH_X - addW - 3;
    // Match gameplay positioning: vertically center with question icon, then -5px
    let questionMarkH = 0;
    if (iconImg && iconImg.width > 0) {
      const qW = ICON_MAX_W;
      const qAspect = iconImg.height / iconImg.width;
      questionMarkH = qW * qAspect;
    }
    const addY = ICON_Y + (questionMarkH / 2) - (addH / 2) - 5;
    image(addDummyImg, addX, addY, addW, addH);
    // Cache rect for click detection
    window.__addDummyRectStart = { x: addX, y: addY, w: addW, h: addH };
    // Check hover for tooltip
    if (mouseX >= addX && mouseX <= addX + addW && mouseY >= addY && mouseY <= addY + addH) {
      hoveredIcon = 'addDummy';
      drawTooltip(addX - 6, addY, addW, addH); // Move 6px to the left
    }
  }
  
  // Draw title and instructions
  // (Start button rendered as an HTML/SVG overlay) 
}

function drawGame() {
  // Reset tooltip hover state each frame
  hoveredIcon = null;
  
  // Update physics (keep running even during popups so dummies continue moving)
  if (engine) {
    Matter.Engine.update(engine);
  }
  
  // Enforce floor boundary - keep dummies above the bottom of screen
  for (let dummy of dummies) {
    let bottomY = dummy.body.position.y + dummy.radius;
    if (bottomY > height) {
      let correction = bottomY - height;
      Matter.Body.setPosition(dummy.body, { 
        x: dummy.body.position.x, 
        y: dummy.body.position.y - correction 
      });
      // Stop downward velocity and add strong damping to prevent jitter
      if (dummy.body.velocity.y > 0) {
        Matter.Body.setVelocity(dummy.body, { 
          x: dummy.body.velocity.x * 0.8, 
          y: 0 
        });
        // Reduce angular velocity to prevent spinning/jittering
        Matter.Body.setAngularVelocity(dummy.body, dummy.body.angularVelocity * 0.5);
      }
    }
  }
  
  // Enforce ceiling collision early so dummies never render above the line
  checkCeilingSquish();

  // Additional damping for compressed dummies to reduce jitter
  let ceilingBottomY = getCeilingCollisionY();
  let availableSpace = height - ceilingBottomY;
  if (availableSpace <= 200) {
    for (let dummy of dummies) {
      // If dummy is in the compressed zone, apply extra damping
      if (dummy.body.position.y > height - 150) {
        Matter.Body.setVelocity(dummy.body, {
          x: dummy.body.velocity.x * 0.95,
          y: dummy.body.velocity.y * 0.95
        });
        Matter.Body.setAngularVelocity(dummy.body, dummy.body.angularVelocity * 0.8);
      }
    }
  }
  
  // Draw flowing background
  drawBackgrounds();
  
  // Draw dummies using the actual dummy image (only if not sweeping, since dead dummies are removed)
  if (!isSweeping) {
    for (let dummy of dummies) {
      let pos = dummy.body.position;
      let angle = dummy.body.angle;
      
      push();
      translate(pos.x, pos.y);
      rotate(angle);
      
      // Use the randomly assigned visual variant for this dummy
      const variantImg = dummyImgs[dummy.visualVariant];
      if (variantImg && variantImg.width > 0) {
        // Draw the dummy image scaled to fit the physics body
        let imgSize = dummy.radius * 2;
        imageMode(CENTER);
        image(variantImg, 0, 0, imgSize, imgSize);
        imageMode(CORNER);
      } else {
        // Fallback: draw as circle if image not loaded
        let dummyColors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#FFA07A', '#98D8C8', '#F7DC6F', '#BB8FCE'];
        fill(dummyColors[dummy.colorType]);
        stroke(0);
        strokeWeight(2);
        circle(0, 0, dummy.radius * 2);
      }
      
      pop();
    }
  }
  
  // Draw blood particles
  for (let i = bloodParticles.length - 1; i >= 0; i--) {
    let p = bloodParticles[i];
    p.life--;
    // Apply horizontal and vertical motion
    p.x += (p.vx !== undefined ? p.vx : 0);
    p.y += p.vy;
    // Apply gravity for confetti-like falling
    p.vy += 0.4; // Gravity
    
    // Use the particle's stored color with fading alpha
    const maxLife = 70; // Max possible life from creation
    fill(p.color[0], p.color[1], p.color[2], map(p.life, 0, maxLife, 0, 255));
    noStroke();
    circle(p.x, p.y, p.size);
    
    if (p.life <= 0) {
      bloodParticles.splice(i, 1);
    }
  }

  // If sweeping, wait for blood to clear, then handle transition
  if (isSweeping) {
    if (waitingForBloodClear) {
      if (bloodParticles.length === 0) {
        if (bloodClearedAt === 0) {
          bloodClearedAt = millis();
        } else if (millis() - bloodClearedAt >= 30) { // very short delay
          waitingForBloodClear = false;
          bloodClearedAt = 0;
          
          // If going home, skip ceiling animation and fade out directly
          if (goHomeAfterSweep) {
            goHomeAfterSweep = false;
            isSweeping = false;
            risingAfterSweep = false;
            // Reset ceiling position immediately without animation
            ceilingY = 25;
            if (ceiling) {
              Matter.Body.setPosition(ceiling, { x: width / 2, y: ceilingY });
            }
            resetToStart();
          } else {
            // Refresh: only animate ceiling if it had moved; otherwise, don't move at all
            const targetY = 25;
            if (Math.abs(ceilingY - targetY) < 0.5) {
              // Already at target, skip animation entirely
              risingAfterSweep = false;
              isSweeping = false;
              if (ceiling) {
                Matter.Body.setPosition(ceiling, { x: width / 2, y: targetY });
              }
              // If a reset requested a post-reset spawn, do it now
              if (spawnAfterReset) {
                spawnAfterReset = false;
                spawnOneRandomDummy();
              }
            } else {
              // Animate back to target
              ceilingStartY = ceilingY;
              ceilingTargetY = targetY;
              ceilingAnimationStart = millis();
              ceilingAnimating = true;
              ceilingAnimationType = 'entry'; // ease-out cubic up movement
              risingAfterSweep = true;
            }
          }
        }
      }
    } else if (risingAfterSweep && !ceilingAnimating) {
      // Ceiling finished rising; finalize sweep (refresh only)
      risingAfterSweep = false;
      isSweeping = false;
      // Ensure physics body matches logical position
      if (ceiling) {
        Matter.Body.setPosition(ceiling, { x: width / 2, y: ceilingY });
      }
      // ALWAYS spawn a random dummy after ceiling rises back up (refresh/game over)
      console.log('Ceiling finished rising after sweep, spawning random dummy');
      spawnAfterReset = false; // Clear flag
      spawnOneRandomDummy();
      // New per-round squish end condition
      setNewSquishThreshold();
    }
  }
  
  // Draw ceiling as a line image (stretched to fit width) with fade-in/out
  push();
  tint(112, 104, 84, refreshOpacity); // #706854 with fade in/out
  if (ceilingImg && ceilingImg.width > 0) {
    // Stretch the squiggly line to fill entire width (eliminates gaps)
    let ceilingHeight = ceilingImg.height;
    image(ceilingImg, 0, ceilingY, width, ceilingHeight);
  } else {
    // Fallback: simple thick line
    stroke(100, refreshOpacity); // Apply opacity to stroke as well
    strokeWeight(6);
    line(0, ceilingY + 15, width, ceilingY + 15);
  }
  pop();
  
  // Apply white particles on top of ceiling, under icons
  drawTopBlurAndNoise();
  
  // Draw MORE button (left side, higher up, closer to edge) with fade-in
  push();
  tint(255, refreshOpacity); // Use same opacity as refresh icon
  // Ensure symmetry with LESS: use the same edge margin as LESS button has on the right
  const btnW = 246.4, btnH = 140;
  // Compute LESS X first to derive right margin for symmetry
  const lessBaseX = width - 196 - 150 - 15; // existing right side placement
  const rightMargin = width - (lessBaseX + btnW);
  let moreX = rightMargin; // symmetric left margin
  let moreY = height * 0.33; // Responsive: 33% down the screen (1/3 from top)
  if (moreButtonImg && moreButtonImg.width > 0) {
    // BROWNMORE.svg is 352x200, scaled to 140% (176*1.4 = 246.4, 100*1.4 = 140)
    image(moreButtonImg, moreX, moreY, 246.4, 140);
  } else {
    // Fallback
    fill(100, 200, 100, refreshOpacity);
    stroke(0);
    strokeWeight(3);
    rect(moreX, moreY, 168, 84, 10);
    fill(0, refreshOpacity);
    noStroke();
    textSize(28);
    textAlign(CENTER, CENTER);
    text('MORE', moreX + 84, moreY + 42);
  }
  pop();
  
  // Draw LESS button (right side, higher up, closer to edge) with fade-in
  push();
  tint(255, refreshOpacity); // Use same opacity as refresh icon
  let lessX = lessBaseX; // keep original right-side placement
  let lessY = height * 0.33; // Responsive: 33% down the screen (1/3 from top)
  if (lessButtonImg && lessButtonImg.width > 0) {
    // BROWNMORE.svg is 352x200, scaled to 140% (176*1.4 = 246.4, 100*1.4 = 140)
    image(lessButtonImg, lessX, lessY, 246.4, 140);
  } else {
    // Fallback
    fill(200, 100, 100, refreshOpacity);
    stroke(0);
    strokeWeight(3);
    rect(lessX, lessY, 168, 84, 10);
    fill(0, refreshOpacity);
    noStroke();
    textSize(28);
    textAlign(CENTER, CENTER);
    text('LESS', lessX + 84, lessY + 42);
  }
  pop();
  
  // Draw instruction text if showing (center-top, fades in/out)
  if (showInstructions && instructionImg && instructionImg.width > 0) {
    push();
    // If we're fading out to start, fade the instructions in sync with other UI elements
    let effectiveAlpha = instructionOpacity;
    if (gameState === 'FADE_OUT_TO_START') {
      effectiveAlpha = instructionOpacity * (refreshOpacity / 255);
    }
    tint(255, effectiveAlpha);
    // Calculate size: 70% of original size (max ~470px wide or 49% of screen width)
    const instrMaxW = Math.min(470, width * 0.49);
    const instrAspect = instructionImg.height / instructionImg.width;
    const instrW = instrMaxW;
    const instrH = instrW * instrAspect;
    const instrX = (width - instrW) / 2;
    const instrY = height * 0.25; // Slightly toward top
    image(instructionImg, instrX, instrY, instrW, instrH);
    pop();
  }
  
  // Draw question mark icon (top-left)
  let questionMarkH = 0;
  if (iconImg && iconImg.width > 0) {
    const iconW = ICON_MAX_W;
    const aspect = iconImg.height / iconImg.width;
    const iconH = iconW * aspect;
    questionMarkH = iconH;
    const qY = ICON_Y + QUESTION_Y_OFFSET;
    image(iconImg, ICON_X, qY, iconW, iconH);
    // Check hover for tooltip
    if (mouseX >= ICON_X && mouseX <= ICON_X + iconW && mouseY >= qY && mouseY <= qY + iconH) {
      hoveredIcon = 'question';
      drawTooltip(ICON_X, qY, iconW, iconH);
    }
  }
  
  // Draw home icon next to question mark (top-left, scaled 110%, vertically centered) with fade-in
  if (homeImg && homeImg.width > 0) {
    push();
    tint(255, refreshOpacity); // Fade in with same timing as refresh
    const homeW = HOME_MAX_W;
    const aspect = homeImg.height / homeImg.width;
    const homeH = homeW * aspect;
    // Center vertically with question mark
    const homeY = ICON_Y + (questionMarkH / 2) - (homeH / 2);
    image(homeImg, HOME_X, homeY, homeW, homeH);
    pop();
    // Check hover for tooltip
    if (mouseX >= HOME_X && mouseX <= HOME_X + homeW && mouseY >= homeY && mouseY <= homeY + homeH) {
      hoveredIcon = 'home';
      drawTooltip(HOME_X, homeY, homeW, homeH);
    }
  }
  
  // Draw add-dummy icon at far right (always visible, no fade)
  if (addDummyImg && addDummyImg.width > 0) {
    const addW = ADD_MAX_W;
    const addAspect = addDummyImg.height / addDummyImg.width;
    const addH = addW * addAspect;
    const addX = width - REFRESH_X - addW - 3;
    const addY = ICON_Y + (questionMarkH / 2) - (addH / 2) - 5; // 5px higher
    image(addDummyImg, addX, addY, addW, addH);
    // Store for click detection
    window.__addDummyRect = { x: addX, y: addY, w: addW, h: addH };
    // Check hover for tooltip
    if (mouseX >= addX && mouseX <= addX + addW && mouseY >= addY && mouseY <= addY + addH) {
      hoveredIcon = 'addDummy';
      drawTooltip(addX - 6, addY, addW, addH); // Move 6px to the left
    }
  }
  
  // Draw refresh icon to the left of add-dummy (with fade-in)
  if (refreshImg && refreshImg.width > 0) {
    push();
    tint(255, refreshOpacity); // Fade in
    const refreshW = REFRESH_MAX_W;
    const aspect = refreshImg.height / refreshImg.width;
    const refreshH = refreshW * aspect;
    const refreshY = ICON_Y + (questionMarkH / 2) - (refreshH / 2);
    const refreshX = width - REFRESH_X - ADD_MAX_W - ADD_SPACING - refreshW - 8; // 8px more to the left
    image(refreshImg, refreshX, refreshY, refreshW, refreshH);
    // Store for click detection
    window.__refreshRect = { x: refreshX, y: refreshY, w: refreshW, h: refreshH };
    pop();
    // Check hover for tooltip
    if (mouseX >= refreshX && mouseX <= refreshX + refreshW && mouseY >= refreshY && mouseY <= refreshY + refreshH) {
      hoveredIcon = 'refresh';
      drawTooltip(refreshX, refreshY, refreshW, refreshH);
    }
  }
  
  // Help popup is now drawn globally at end of draw(); nothing else here
  
  // Ceiling squish is enforced earlier before rendering to avoid visual overlap

  // Draw hover popup for the dummy under the mouse (if any)
  drawDummyHoverPopup();
}

function drawDummyHoverPopup() {
  if (isHelpOpen) return; // Don't show trait popups when help is open
  if (isAddDummyOpen) return; // Don't show trait popups when add-dummy input is open
  if (gameState !== 'PLAY') return;
  if (!dummies.length) return;
  // Find the closest dummy under mouse within its radius
  let hovered = null;
  let bestScore = Infinity;
  for (let dummy of dummies) {
    const dx = mouseX - dummy.body.position.x;
    const dy = mouseY - dummy.body.position.y;
    const distSq = dx * dx + dy * dy;
    const r = dummy.radius;
    if (distSq <= r * r) {
      // Prefer the one whose center is closest to mouse
      if (distSq < bestScore) {
        bestScore = distSq;
        hovered = dummy;
      }
    }
  }
  if (!hovered) return;

  // Ensure traits exist (in case some were spawned before lists loaded)
  if (!hovered.traits) {
    const t = getUniqueTraitCombo();
    hovered.traits = t || { name: 'Unknown', age: '—', occupation: '—' };
  }

  const nameTxt = hovered.traits.name;
  // Only add "years old" if age is provided
  const ageTxt = hovered.traits.age ? hovered.traits.age + ' years old' : '';
  const occTxt = hovered.traits.occupation;

  push();
  // Popup layout with monospace font (match icon tooltips)
  textFont('monospace');
  textAlign(LEFT, TOP);
  textSize(16);
  const w1 = textWidth(nameTxt);
  textSize(14);
  const w2 = ageTxt ? textWidth(ageTxt) : 0;
  const w3 = occTxt ? textWidth(occTxt) : 0;
  const pad = 10;
  const boxW = Math.min(Math.max(w1, Math.max(w2, w3)) + pad * 2, 320);
  const lineH1 = 18;
  const lineH = 16;
  // Adjust box height based on which fields have content
  let boxH = pad + lineH1 + pad; // Name always shown
  if (ageTxt) boxH += 6 + lineH;
  if (occTxt) boxH += 4 + lineH;

  // Position near the dummy (to the right and above)
  let px = hovered.body.position.x + hovered.radius + 14;
  let py = hovered.body.position.y - hovered.radius - boxH - 14;
  // Keep on-screen
  px = constrain(px, 8, width - boxW - 8);
  py = constrain(py, 8, height - boxH - 8);

  // Draw box (white background)
  noStroke();
  fill(255);
  rect(px, py, boxW, boxH, 8);
  // Border (light grey)
  noFill();
  stroke(0, 40);
  strokeWeight(1);
  rect(px + 0.5, py + 0.5, boxW - 1, boxH - 1, 8);
  
  // Draw text in #706854 (match icon tooltip color)
  noStroke();
  fill('#706854');
  textSize(16);
  text(nameTxt, px + pad, py + pad);
  
  // Only draw age and occupation if they exist
  let currentY = py + pad + lineH1;
  if (ageTxt) {
    textSize(14);
    text(ageTxt, px + pad, currentY + 6);
    currentY += 6 + lineH;
  }
  if (occTxt) {
    textSize(14);
    text(occTxt, px + pad, currentY + 4);
  }
  pop();
}

// ----------------------
// Packedness helpers (overlap-based)
// ----------------------
function circleOverlapArea(r1, r2, d) {
  // No overlap
  if (d >= r1 + r2) return 0;
  // One inside another
  if (d <= Math.abs(r1 - r2)) {
    const rMin = Math.min(r1, r2);
    return Math.PI * rMin * rMin;
  }
  // Partial overlap
  const r1Sq = r1 * r1;
  const r2Sq = r2 * r2;
  // Guard against floating error domain issues
  const alpha = Math.acos(Math.min(1, Math.max(-1, (d * d + r1Sq - r2Sq) / (2 * d * r1))));
  const beta = Math.acos(Math.min(1, Math.max(-1, (d * d + r2Sq - r1Sq) / (2 * d * r2))));
  const term = 0.5 * Math.sqrt(Math.max(0, (-d + r1 + r2) * (d + r1 - r2) * (d - r1 + r2) * (d + r1 + r2)));
  return r1Sq * alpha + r2Sq * beta - term;
}

function computePackedness(dArr) {
  const n = dArr.length;
  if (n === 0) return { avgCover: 0, heavyShare: 0 };
  // Filter to only settled, non-newborn dummies to avoid false "packed" during spawn-in air
  const now = millis();
  const eligible = [];
  for (let k = 0; k < n; k++) {
    const dk = dArr[k];
    const age = (dk.spawnTime != null) ? (now - dk.spawnTime) : Infinity; // old dummies with no stamp count
    const vx = dk.body.velocity.x || 0;
    const vy = dk.body.velocity.y || 0;
    const speed = Math.sqrt(vx * vx + vy * vy);
    if (age >= PACKED_GRACE_MS && speed <= PACKED_MAX_SPEED) {
      eligible.push(dk);
    }
  }
  const m = eligible.length;
  if (m === 0) return { avgCover: 0, heavyShare: 0 };
  let coverSum = 0;
  let heavyCount = 0;
  for (let i = 0; i < m; i++) {
    const di = eligible[i];
    const xi = di.body.position.x;
    const yi = di.body.position.y;
    const ri = di.radius;
    const areaI = Math.PI * ri * ri;
    let coverFrac = 0;
    for (let j = 0; j < m; j++) {
      if (i === j) continue;
      const dj = eligible[j];
      const dx = xi - dj.body.position.x;
      const dy = yi - dj.body.position.y;
      const d = Math.sqrt(dx * dx + dy * dy);
      // Quick reject
      if (d >= ri + dj.radius) continue;
      const ovl = circleOverlapArea(ri, dj.radius, d);
      coverFrac += ovl / areaI;
      if (coverFrac >= 1) { coverFrac = 1; break; }
    }
    coverSum += coverFrac;
    if (coverFrac >= PACKED_HEAVY_COVER_THRESHOLD) heavyCount++;
  }
  const avgCover = coverSum / m;
  const heavyShare = heavyCount / m;
  return { avgCover, heavyShare };
}

// Estimate if there is visible room to spawn a minimum-sized dummy near the top band
function hasSpawnRoom(dArr) {
  const now = millis();
  // Use only settled dummies to evaluate static gaps
  const settled = dArr.filter(d => {
    const age = (d.spawnTime != null) ? (now - d.spawnTime) : Infinity;
    const vx = d.body.velocity.x || 0;
    const vy = d.body.velocity.y || 0;
    const speed = Math.sqrt(vx * vx + vy * vy);
    return age >= PACKED_GRACE_MS && speed <= PACKED_MAX_SPEED;
  });
  const ceilingBottomY = getCeilingCollisionY();
  // Compute a top band Y similar to the MORE spawn baseline
  let topMostY = Infinity;
  for (let d of settled) {
    topMostY = Math.min(topMostY, d.body.position.y - 120); // ~baseRadius*4
  }
  if (!isFinite(topMostY)) {
    // No settled dummies yet, clearly there is room
    return true;
  }
  let bandY = Math.max(topMostY, ceilingBottomY + SPAWN_MIN_RADIUS + SPAWN_BAND_MARGIN_Y);
  // Sample across width
  const left = SPAWN_MARGIN_X;
  const right = width - SPAWN_MARGIN_X;
  if (right - left < SPAWN_MIN_RADIUS * 2) return false;
  for (let i = 0; i < SPAWN_SAMPLES; i++) {
    const x = lerp(left, right, i / (SPAWN_SAMPLES - 1));
    // try a few y offsets within a small band
    for (let dy of [-10, 0, 10]) {
      const y = bandY + dy;
      // Must be below ceiling
      if (y - SPAWN_MIN_RADIUS < ceilingBottomY + SPAWN_BAND_CLEAR) continue;
      let clear = true;
      for (let d of settled) {
        const distTo = dist(x, y, d.body.position.x, d.body.position.y);
        if (distTo < (SPAWN_MIN_RADIUS + d.radius + SPAWN_BAND_CLEAR)) {
          clear = false; break;
        }
      }
      if (clear) return true;
    }
  }
  return false;
}

function drawTopBlurAndNoise() {
  // White grain particles at top, under icons - denser at very top, fixed position
  try {
    const blurHeight = 120; // Increased from 50 to 120 for longer gradation area
    const spanW = width;
    
    // Generate particles once and cache them permanently with fixed seed
    if (!window.__noiseGraphic || !window.__noiseGenerated) {
      window.__noiseGraphic = createGraphics(spanW, blurHeight);
      const ng = window.__noiseGraphic;
      ng.clear();
      ng.noStroke();
      
      // Use fixed random seed for consistent particle pattern
      randomSeed(12345);
      
      // Particle density increases toward top with smooth gradient distribution
      for (let y = 0; y < blurHeight; y += 2) { // Skip every other row for less grain
        const t = y / Math.max(1, (blurHeight - 1));
        // Smooth exponential fade to avoid visible lines
        const fade = Math.pow(1 - t, 4.0); // Smoother, longer fade
        // Dense at very top, gradually fade to 0 at bottom
        let density = fade * 0.25; // Reduced from 0.5 to 0.25 for less grain
        if (y === 0) {
          density = 0.6; // Reduced from 1.0 to 0.6 for subtler top
        }
        
        for (let x = 0; x < spanW; x += 2) { // Skip every other column for less grain
          if (random() < density) {
            // Draw tiny white particle (1px for finer grain)
            ng.fill(255, 255, 255, random(80, 140)); // Reduced alpha for subtler effect
            ng.rect(x, y, 1, 1);
          }
        }
      }
      
      // Reset random seed back to time-based
      randomSeed(millis());
      
      window.__noiseGenerated = true;
    }
    // Always draw the same cached static particles at full opacity (never fade)
    if (window.__noiseGraphic) {
      push();
      tint(255, 255); // Force full opacity regardless of any global tint
      image(window.__noiseGraphic, 0, 0);
      pop();
    }
  } catch (e) {
    // Fail silently if not supported
  }
}
function drawBackgrounds() {
  // Draw current background
  image(backgrounds[currentBg], transitionX, 0, width, height);
  
  // Draw next background
  let nextBg = (currentBg + 1) % backgrounds.length;
  image(backgrounds[nextBg], transitionX + width, 0, width, height);
  
  // Update transition - always animate smoothly
  transitionX -= TRANSITION_SPEED;
  
  // When transition is complete, reset and update current background
  if (transitionX <= -width) {
    transitionX = 0;
    currentBg = nextBg;
  }
}

// ----------------------
// Add Dummy Dialog (HTML inputs over canvas)
// ----------------------
function openAddDummyDialog() {
  if (isAddDummyOpen) return;
  isAddDummyOpen = true;
  createAddDummyInputs();
  
  // Blur the start button if on start screen (match canvas blur amount)
  if (gameState === 'START') {
    const startBtn = document.getElementById('startBtn');
    if (startBtn) {
      startBtn.style.filter = 'blur(1px)';
    }
  }
}

function closeAddDummyDialog() {
  isAddDummyOpen = false;
  destroyAddDummyInputs();
  
  // Remove blur from start button
  const startBtn = document.getElementById('startBtn');
  if (startBtn) {
    startBtn.style.filter = 'none';
  }
}

function createAddDummyInputs() {
  // Define popup rect (10px wider)
  const popW = Math.min(370, Math.floor(width * 0.5) + 10);
  const popH = Math.min(280, Math.floor(height * 0.5));
  const popX = Math.floor((width - popW) / 2);
  const popY = Math.floor((height - popH) / 2);
  lastAddPopupRect = { x: popX, y: popY, w: popW, h: popH };

  // Create inputs
  nameInputEl = createInput('');
  ageInputEl = createInput('');
  occInputEl = createInput('');
  addOkBtnEl = createButton('OK');

  // Styling (bigger font size)
  const z = '2000';
  for (const el of [nameInputEl, ageInputEl, occInputEl, addOkBtnEl]) {
    el.style('position', 'absolute');
    el.style('z-index', z);
    el.style('font-size', '18px'); // Increased from 16px
    el.style('padding', '8px 10px');
    el.style('border', '1px solid #333');
    el.style('border-radius', '6px');
    el.style('background', '#FFFFFF');
  }
  addOkBtnEl.style('cursor', 'pointer');
  addOkBtnEl.style('background', '#222');
  addOkBtnEl.style('color', '#FFF');

  // Position them now
  positionAddDummyInputs(lastAddPopupRect);

  // Common handler for OK action
  const handleOk = () => {
    const name = (nameInputEl.value() || '').trim() || 'Anonymous';
    const age = (ageInputEl.value() || '').trim();
    const occupation = (occInputEl.value() || '').trim();
    const traits = { name, age, occupation };
    addTraitsAndPersist(traits);

    // If not in PLAY, transition; then spawn when ready
    if (gameState !== 'PLAY') {
      pendingCustomDummy = traits;
      // Trigger fade out to PLAY
      gameState = 'FADE_OUT';
      window.gameState = 'FADE_OUT';
      fadeStartTime = millis();
      // Reset ceiling to start position above screen
      ceilingStartY = -300;
      ceilingY = -300;
    } else {
      spawnCustomDummy(traits);
    }
    closeAddDummyDialog();
  };

  // OK button click handler
  addOkBtnEl.mousePressed(() => {
    // Shield the canvas from this click so it doesn't count as a gameplay click
    suppressCanvasClickUntil = millis() + 250;
    handleOk();
  });

  // Also stop native event propagation to the canvas for extra safety
  if (addOkBtnEl && addOkBtnEl.elt) {
    const stop = (e) => { try { e.stopPropagation(); e.preventDefault(); } catch {} };
    addOkBtnEl.elt.addEventListener('mousedown', stop);
    addOkBtnEl.elt.addEventListener('mouseup', stop);
    addOkBtnEl.elt.addEventListener('click', stop);
  }

  // Enter key handler for all inputs
  const handleEnter = (event) => {
    if (event.key === 'Enter') {
      handleOk();
    }
  };
  if (nameInputEl) nameInputEl.elt.addEventListener('keydown', handleEnter);
  if (ageInputEl) ageInputEl.elt.addEventListener('keydown', handleEnter);
  if (occInputEl) occInputEl.elt.addEventListener('keydown', handleEnter);
}

function positionAddDummyInputs(rect) {
  const { x, y, w, h } = rect;
  // Align inputs horizontally with labels drawn in draw() (keep fractions in sync)
  const labelX = x + Math.floor(w * 0.14);
  const startY = y + Math.floor(h * 0.30) + 10; // Updated to match draw code + 10px offset
  const rowGap = Math.floor(h * 0.14); // Updated to match draw code (0.14)
  const labelW = Math.floor(w * 0.24);
  const inputX = labelX + labelW + Math.floor(w * 0.03) + 15; // Moved 15px to the right
  const inputW = Math.min(312, Math.floor(w * 0.38)); // 240 * 1.3 = 312
  const inputH = 36; // 28 * 1.3 = 36.4 ≈ 36
  const lineOffset = Math.floor(inputH * 0.8);

  // Common styles: single underline, transparent bg, monospace font, #706854
  const applyInputStyles = (el) => {
    if (!el) return;
    el.style('background', 'transparent');
    el.style('border', 'none');
    el.style('border-bottom', '2px solid #706854');
    el.style('border-radius', '0');
    el.style('-webkit-appearance', 'none');
    el.style('appearance', 'none');
    el.style('outline', 'none');
    el.style('color', '#706854');
    el.style('font-family', "'JetBrains Mono', 'JetBrainsMono', monospace");
    el.style('font-size', '23px'); // 18 * 1.3 = 23.4 ≈ 23
    el.style('padding', '0');
  };

  applyInputStyles(nameInputEl);
  applyInputStyles(ageInputEl);
  applyInputStyles(occInputEl);

  if (nameInputEl) nameInputEl.position(inputX, startY + lineOffset - inputH - 5);
  if (nameInputEl) nameInputEl.size(inputW, inputH);
  if (ageInputEl) ageInputEl.position(inputX, startY + rowGap + lineOffset - inputH - 5);
  if (ageInputEl) ageInputEl.size(inputW, inputH);
  if (occInputEl) occInputEl.position(inputX, startY + 2 * rowGap + lineOffset - inputH - 5);
  if (occInputEl) occInputEl.size(inputW, inputH);

  // Style and position OK button (icon background, no text)
  // Reduce to 90% of current size: 101*0.9 ≈ 91, 34*0.9 ≈ 31
  const okW = 91, okH = 31;
  // Adjust OK position: move 5px up from current
  if (addOkBtnEl) addOkBtnEl.position(x + Math.floor((w - okW) / 2), y + h - okH - Math.floor(h * 0.12) - 9);
  if (addOkBtnEl) {
    addOkBtnEl.size(okW, okH);
    addOkBtnEl.html(''); // no text
    addOkBtnEl.style('background-color', 'transparent');
    addOkBtnEl.style('background-image', "url('libraries/assets/OK.svg')");
    addOkBtnEl.style('background-repeat', 'no-repeat');
    addOkBtnEl.style('background-position', 'center');
    addOkBtnEl.style('background-size', 'contain');
    addOkBtnEl.style('border', 'none');
    addOkBtnEl.style('border-radius', '0');
    addOkBtnEl.style('color', 'transparent'); // hide any text caret
    addOkBtnEl.style('cursor', 'pointer');
  }

  // Hover effect: turn icon white using filter
  if (addOkBtnEl && addOkBtnEl.elt) {
    addOkBtnEl.elt.onmouseenter = () => {
      addOkBtnEl.style('filter', 'brightness(0) saturate(100%) invert(100%)');
    };
    addOkBtnEl.elt.onmouseleave = () => {
      addOkBtnEl.style('filter', 'none');
    };
  }
}

function destroyAddDummyInputs() {
  try { if (nameInputEl) nameInputEl.remove(); } catch { }
  try { if (ageInputEl) ageInputEl.remove(); } catch { }
  try { if (occInputEl) occInputEl.remove(); } catch { }
  try { if (addOkBtnEl) addOkBtnEl.remove(); } catch { }
  nameInputEl = ageInputEl = occInputEl = addOkBtnEl = null;
}

function addTraitsAndPersist(traits) {
  // Add to in-memory lists
  if (traits.name && !NAME_LIST.includes(traits.name)) NAME_LIST.push(traits.name);
  if (traits.age && !AGE_LIST.includes(traits.age)) AGE_LIST.push(traits.age);
  if (traits.occupation && !OCC_LIST.includes(traits.occupation)) OCC_LIST.push(traits.occupation);
  // Persist to localStorage
  try {
    const raw = localStorage.getItem('customTraits');
    const arr = raw ? JSON.parse(raw) : [];
    arr.push(traits);
    localStorage.setItem('customTraits', JSON.stringify(arr));
  } catch (e) {
    console.warn('Failed to persist custom traits', e);
  }
}

function spawnCustomDummy(traits) {
  // Spawn near the top center beneath the ceiling line
  const x = width / 2;
  const baseRadius = 22; // Match other dummies
  // Weighted random scale: 0.7-2x with bias toward 1x-1.3x
  const rand = Math.random();
  let randomScale;
  if (rand < 0.6) {
    // 60% chance: 1x to 1.3x
    randomScale = 1.0 + Math.random() * 0.3;
  } else if (rand < 0.8) {
    // 20% chance: 0.7x to 1x
    randomScale = 0.7 + Math.random() * 0.3;
  } else {
    // 20% chance: 1.3x to 2x
    randomScale = 1.3 + Math.random() * 0.7;
  }
  const scaledRadius = baseRadius * dummyScale * randomScale; // Apply screen scale like other dummies
  const ceilingBottomY = getCeilingCollisionY();
  const y = Math.max(ceilingBottomY + scaledRadius + 40, 120);

  let body = Matter.Bodies.circle(x, y, scaledRadius, {
    restitution: 0.1,
    friction: 0.8,
    frictionAir: 0.005,
    density: 0.003
  });

  Matter.World.add(world, body);
  Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.2);

  const t = {
    name: traits.name || 'Anonymous',
    age: traits.age || '',
    occupation: traits.occupation || ''
  };
  const key = t.name + '|' + t.age + '|' + t.occupation;
  usedTraitCombos.add(key);

  // Randomly select one of the 14 new gender variant dummy assets with weighted probability
  // newgend2,3,4,5,6,13 (indices 1,2,3,4,5,12) have 35% higher probability
  const roll = Math.random() * 16.1;
  let randomVariantIndex;
  if (roll < 1.0) randomVariantIndex = 0;
  else if (roll < 2.35) randomVariantIndex = 1;
  else if (roll < 3.7) randomVariantIndex = 2;
  else if (roll < 5.05) randomVariantIndex = 3;
  else if (roll < 6.4) randomVariantIndex = 4;
  else if (roll < 7.75) randomVariantIndex = 5;
  else if (roll < 8.75) randomVariantIndex = 6;
  else if (roll < 9.75) randomVariantIndex = 7;
  else if (roll < 10.75) randomVariantIndex = 8;
  else if (roll < 11.75) randomVariantIndex = 9;
  else if (roll < 12.75) randomVariantIndex = 10;
  else if (roll < 13.75) randomVariantIndex = 11;
  else if (roll < 15.1) randomVariantIndex = 12;
  else randomVariantIndex = 13;
  dummies.push({
    body,
    id: nextDummyId++,
    radius: scaledRadius,
    colorType: Math.floor(Math.random() * 7),
    traits: t,
    spawnTime: millis(),
    visualVariant: randomVariantIndex
  });
}

function mousePressed() {
  // If we just clicked a popup control, suppress this canvas click
  if (millis && typeof millis === 'function') {
    try {
      if (millis() < suppressCanvasClickUntil) {
        return;
      }
    } catch {}
  }
  console.log('Mouse pressed! GameState:', gameState, 'at', mouseX, mouseY);
  // If help popup is open, only handle OK click and block other interactions
  if (isHelpOpen) {
    // If click is outside popup rect, close
    if (lastPopupRect) {
      const { x: px, y: py, w: pw, h: ph } = lastPopupRect;
      const insidePopup = mouseX >= px && mouseX <= px + pw && mouseY >= py && mouseY <= py + ph;
      if (!insidePopup) {
        isHelpOpen = false;
        updateHelpOverlayLayering();
        return;
      }
    }
    // If click is inside OK rect, close
    if (lastOkRect) {
      const { x, y, w, h } = lastOkRect;
      if (mouseX >= x && mouseX <= x + w && mouseY >= y && mouseY <= y + h) {
        isHelpOpen = false;
        updateHelpOverlayLayering();
      }
    }
    return;
  }
  // If add-dummy dialog is open, check if clicked outside popup to close it
  if (isAddDummyOpen) {
    // Check if click is outside popup area
    if (lastAddPopupRect) {
      const { x: px, y: py, w: pw, h: ph } = lastAddPopupRect;
      const insidePopup = mouseX >= px && mouseX <= px + pw && mouseY >= py && mouseY <= py + ph;
      if (!insidePopup) {
        closeAddDummyDialog();
      }
    }
    return;
  }
  
  // Question mark icon opens help popup (works across screens)
  if (iconImg && iconImg.width > 0) {
    const iconW = ICON_MAX_W;
    const aspect = iconImg.height / iconImg.width;
    const iconH = iconW * aspect;
    const qY = ICON_Y + QUESTION_Y_OFFSET;
    if (mouseX >= ICON_X && mouseX <= ICON_X + iconW && mouseY >= qY && mouseY <= qY + iconH) {
      isHelpOpen = true;
      updateHelpOverlayLayering();
      return;
    }
  }

  // Add-dummy icon click in PLAY screen
  if (gameState === 'PLAY' && window.__addDummyRect) {
    const r = window.__addDummyRect;
    if (mouseX >= r.x && mouseX <= r.x + r.w && mouseY >= r.y && mouseY <= r.y + r.h) {
      openAddDummyDialog();
      return;
    }
  }

  // Add-dummy icon click in START screen
  if (gameState === 'START' && window.__addDummyRectStart) {
    const r = window.__addDummyRectStart;
    if (mouseX >= r.x && mouseX <= r.x + r.w && mouseY >= r.y && mouseY <= r.y + r.h) {
      openAddDummyDialog();
      return;
    }
  }

  // Check if home icon was clicked (returns to start screen)
  if (gameState === 'PLAY') {
    // Calculate question mark height for vertical centering
    let questionMarkH = 0;
    if (iconImg && iconImg.width > 0) {
      const iconW = ICON_MAX_W;
      const aspect = iconImg.height / iconImg.width;
      questionMarkH = iconW * aspect;
    }
    
    if (homeImg && homeImg.width > 0) {
      const homeW = HOME_MAX_W;
      const aspect = homeImg.height / homeImg.width;
      const homeH = homeW * aspect;
      const homeY = ICON_Y + (questionMarkH / 2) - (homeH / 2);
      
      // Check if mouse is inside the home icon rect
      if (mouseX >= HOME_X && mouseX <= HOME_X + homeW && 
          mouseY >= homeY && mouseY <= homeY + homeH) {
        // Home should trigger the same death animation as refresh, then go home
        console.log('Home clicked');
        if (!isSweeping && dummies.length > 0) {
          goHomeAfterSweep = true;
          performSweep();
        } else {
          resetToStart();
        }
        return;
      }
    }
    
    // Check if refresh icon was clicked (refreshes game, stays in PLAY)
    if (window.__refreshRect) {
      const r = window.__refreshRect;
      if (mouseX >= r.x && mouseX <= r.x + r.w && mouseY >= r.y && mouseY <= r.y + r.h) {
        console.log('Refresh clicked - resetting game');
        // Suppress any fall-through canvas click that might spawn a dummy
        suppressCanvasClickUntil = millis() + 250;
        spawnAfterReset = true; // ensure we spawn after reset completes
        resetGame();
        return;
      }
    }
    
    // Check if MORE button was clicked (left side) - symmetric with LESS
    const btnW = 246.4, btnH = 140;
    const lessBaseX = width - 196 - 150 - 15;
    const rightMargin = width - (lessBaseX + btnW);
    let moreX = rightMargin;
    let moreY = height * 0.33; // Responsive: 33% down the screen (1/3 from top)
    if (mouseX >= moreX && mouseX <= moreX + btnW && mouseY >= moreY && mouseY <= moreY + btnH) {
      console.log('MORE clicked');
      handleMoreClick();
      return;
    }
    
    // Check if LESS button was clicked (right side, higher up, closer to edge) - 140% size
    let lessX = lessBaseX; // keep original right-side placement
    let lessY = height * 0.33; // Responsive: 33% down the screen (1/3 from top)
    if (mouseX >= lessX && mouseX <= lessX + btnW && mouseY >= lessY && mouseY <= lessY + btnH) {
      console.log('LESS clicked');
      handleLessClick();
      return;
    }
    
    // Don't spawn if clicking during button animations or ceiling animation
    if (ceilingAnimating) {
      console.log('Ignoring click during ceiling animation');
      return;
    }
    
    // Check if clicking on an existing dummy (allow dragging if so)
    let clickedOnDummy = false;
    for (let dummy of dummies) {
      let d = dist(mouseX, mouseY, dummy.body.position.x, dummy.body.position.y);
      if (d < dummy.radius) {
        console.log('Clicked on existing dummy - allowing drag');
        clickedOnDummy = true;
        isDragSpawning = false; // Not drag-spawning, dragging a dummy
        break;
      }
    }
    
    // If clicked on dummy, allow dragging (don't spawn or disable constraint)
    if (clickedOnDummy) {
      return;
    }
    
    // Clicked on empty space - start drag-spawning mode
    isDragSpawning = true;
    
    // Spawn dummy at click position if not clicking on a button or dummy
    console.log('Attempting to spawn dummy at', mouseX, mouseY);
    
    // Temporarily disable mouse constraint to prevent grabbing newly spawned dummy
    if (mConstraint) {
      mConstraint.constraint.stiffness = 0;
    }
    
    spawnDummyAt(mouseX, mouseY);
    lastSpawnTime = millis();
  }
}

function mouseDragged() {
  if (isHelpOpen) return; // Block interactions while help is open
  if (isAddDummyOpen) return; // Block interactions while add-dummy dialog is open
  if (gameState === 'PLAY') {
    // If we're in drag-spawn mode (clicked empty space), keep spawning
    if (isDragSpawning) {
      // Keep mouse constraint disabled during drag spawn to prevent grabbing
      if (mConstraint) {
        mConstraint.constraint.stiffness = 0;
      }
      
      // Spawn dummies continuously while dragging
      if (millis() - lastSpawnTime >= 80) {
        spawnDummyAt(mouseX, mouseY);
        lastSpawnTime = millis();
      }
    }
    // Otherwise, we're dragging an existing dummy (mouse constraint handles it)
  }
}

function mouseReleased() {
  if (isHelpOpen) return; // Block interactions while help is open
  if (isAddDummyOpen) return; // Block interactions while add-dummy dialog is open
  // Reset drag-spawn mode
  isDragSpawning = false;
  
  // Re-enable mouse constraint after releasing to allow dragging existing dummies
  if (mConstraint) {
    mConstraint.constraint.stiffness = 0.2;
  }
}

function spawnDummyAt(x, y) {
  if (isSweeping) return;
  if (!engine || !world) {
    console.log('Physics engine not initialized');
    return;
  }
  
  // Generate random scale with weighted distribution: 0.7-2x, favoring 1x-1.3x
  const rand = Math.random();
  let randomScale;
  if (rand < 0.6) {
    // 60% chance: 1x to 1.3x
    randomScale = 1.0 + Math.random() * 0.3;
  } else if (rand < 0.8) {
    // 20% chance: 0.7x to 1x
    randomScale = 0.7 + Math.random() * 0.3;
  } else {
    // 20% chance: 1.3x to 2x
    randomScale = 1.3 + Math.random() * 0.7;
  }
  let baseRadius = 22; // Reduced from 30 to make dummies smaller on average
  let scaledRadius = baseRadius * dummyScale * randomScale; // Apply screen scale and random variation
  
  // Don't spawn if too close to the ceiling line
  let ceilingBottomY = getCeilingCollisionY();
  if (y - scaledRadius < ceilingBottomY + 20) {
    console.log('Too close to ceiling - adjusting Y position. Original Y:', y, 'Ceiling bottom:', ceilingBottomY);
    y = ceilingBottomY + scaledRadius + 20;
    console.log('New Y:', y);
  }
  
  // Don't spawn if clicking directly on existing dummy center
  for (let dummy of dummies) {
    let d = dist(x, y, dummy.body.position.x, dummy.body.position.y);
    if (d < dummy.radius * 0.3) {
      console.log('Too close to existing dummy');
      return;
    }
  }
  
  // Create physics body
  let body = Matter.Bodies.circle(x, y, scaledRadius, {
    restitution: 0.1,
    friction: 0.8,
    frictionAir: 0.01,
    density: 0.003
  });
  
  Matter.World.add(world, body);
  // Give a tiny random spin so they don't all face the same way
  Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.2);
  
  const traits = getUniqueTraitCombo();
  // Randomly select one of the 14 new gender variant dummy assets with weighted probability
  // newgend2,3,4,5,6,13 (indices 1,2,3,4,5,12) have 35% higher probability
  // Weights: 8 variants at 1.0, 6 variants at 1.35
  // Total weight: 8*1.0 + 6*1.35 = 8 + 8.1 = 16.1
  const roll = Math.random() * 16.1;
  let randomVariantIndex;
  if (roll < 1.0) randomVariantIndex = 0; // newgend1
  else if (roll < 2.35) randomVariantIndex = 1; // newgend2 (1.35 weight)
  else if (roll < 3.7) randomVariantIndex = 2; // newgend3 (1.35 weight)
  else if (roll < 5.05) randomVariantIndex = 3; // newgend4 (1.35 weight)
  else if (roll < 6.4) randomVariantIndex = 4; // newgend5 (1.35 weight)
  else if (roll < 7.75) randomVariantIndex = 5; // newgend6 (1.35 weight)
  else if (roll < 8.75) randomVariantIndex = 6; // newgend7
  else if (roll < 9.75) randomVariantIndex = 7; // newgend8
  else if (roll < 10.75) randomVariantIndex = 8; // newgend9
  else if (roll < 11.75) randomVariantIndex = 9; // newgend10
  else if (roll < 12.75) randomVariantIndex = 10; // newgend11
  else if (roll < 13.75) randomVariantIndex = 11; // newgend12
  else if (roll < 15.1) randomVariantIndex = 12; // newgend13 (1.35 weight)
  else randomVariantIndex = 13; // newgend14
  dummies.push({
    body: body,
    id: nextDummyId++,
    radius: scaledRadius,
    colorType: Math.floor(Math.random() * 7),
    traits: traits || null,
    spawnTime: millis(),
    visualVariant: randomVariantIndex // Store which visual variant this dummy uses
  });
  
  console.log('Spawned dummy at', x, y, 'radius:', scaledRadius, 'total dummies:', dummies.length);
}

// Spawn a single random dummy near the top band
function spawnOneRandomDummy() {
  if (!engine || !world) return;
  const ceilingBottomY = getCeilingCollisionY();
  const x = Math.random() * (width - 200) + 100; // keep away from extreme edges
  const y = Math.max(ceilingBottomY + 100, 120); // a bit below the ceiling
  spawnDummyAt(x, y);
}

function handleMoreClick() {
  console.log('handleMoreClick called!');
  if (isSweeping) {
    console.log('Cannot spawn - sweeping');
    return;
  }
  if (!engine || !world) {
    console.log('Cannot spawn - no physics engine');
    return;
  }
  
  let baseRadius = 22; // Reduced from 30 to make dummies smaller on average
  let topMostY = ceilingY + 150;
  
  // Find highest dummy position
  for (let dummy of dummies) {
    if (dummy.body.position.y < topMostY) {
      topMostY = dummy.body.position.y - baseRadius * 4;
    }
  }
  
  topMostY = Math.max(topMostY, ceilingY + 150);
  
  console.log('Spawning dummies at Y:', topMostY);
  
  // Spawn 20-45 dummies
  let numDummies = Math.floor(Math.random() * 26) + 20; // 20 to 45
  console.log('Spawning', numDummies, 'dummies');
  
  for (let i = 0; i < numDummies; i++) {
    // Weighted random scale: 0.7-2x with bias toward 1x-1.3x
    const rand = Math.random();
    let randomScale;
    if (rand < 0.6) {
      // 60% chance: 1x to 1.3x
      randomScale = 1.0 + Math.random() * 0.3;
    } else if (rand < 0.8) {
      // 20% chance: 0.7x to 1x
      randomScale = 0.7 + Math.random() * 0.3;
    } else {
      // 20% chance: 1.3x to 2x
      randomScale = 1.3 + Math.random() * 0.7;
    }
    let scaledRadius = baseRadius * dummyScale * randomScale; // Apply screen scale and random variation
    let randomX = Math.random() * (width - 200) + 100;
    let spawnY = Math.max(topMostY + (Math.random() * 40 - 20), ceilingY + scaledRadius + 50);
    
    let body = Matter.Bodies.circle(randomX, spawnY, scaledRadius, {
      restitution: 0.1,
      friction: 0.8,
      frictionAir: 0.005,
      density: 0.003
    });
    
    Matter.World.add(world, body);
    // Small random spin for variety
    Matter.Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.2);
    
    const traits = getUniqueTraitCombo();
    // Randomly select one of the 14 new gender variant dummy assets with weighted probability
    // newgend2,3,4,5,6,13 (indices 1,2,3,4,5,12) have 35% higher probability
    const roll = Math.random() * 16.1;
    let randomVariantIndex;
    if (roll < 1.0) randomVariantIndex = 0;
    else if (roll < 2.35) randomVariantIndex = 1;
    else if (roll < 3.7) randomVariantIndex = 2;
    else if (roll < 5.05) randomVariantIndex = 3;
    else if (roll < 6.4) randomVariantIndex = 4;
    else if (roll < 7.75) randomVariantIndex = 5;
    else if (roll < 8.75) randomVariantIndex = 6;
    else if (roll < 9.75) randomVariantIndex = 7;
    else if (roll < 10.75) randomVariantIndex = 8;
    else if (roll < 11.75) randomVariantIndex = 9;
    else if (roll < 12.75) randomVariantIndex = 10;
    else if (roll < 13.75) randomVariantIndex = 11;
    else if (roll < 15.1) randomVariantIndex = 12;
    else randomVariantIndex = 13;
    dummies.push({
      body: body,
      id: nextDummyId++,
      radius: scaledRadius,
      colorType: Math.floor(Math.random() * 7),
      traits: traits || null,
      spawnTime: millis(),
      visualVariant: randomVariantIndex
    });
    
    console.log('Spawned dummy', i+1, 'at', randomX, spawnY, 'radius:', scaledRadius);
  }
  
  console.log('Total dummies now:', dummies.length);
}

function handleLessClick() {
  if (isSweeping) return;
  
  console.log('LESS button clicked - lowering ceiling');
  
  // Start ceiling drop animation with bounce effect
  ceilingStartY = ceilingY; // Current position
  ceilingTargetY = ceilingY + 100; // Drop by ~1.3x previous step (from 75px to ~100px)
  ceilingAnimationStart = millis();
  ceilingAnimating = true;
  ceilingAnimationType = 'drop'; // Heavy compressor drop animation
  lastCeilingChangeTime = millis(); // record movement start
  
  // Push down any dummies touching the line
  let ceilingBottomY = getCeilingCollisionY(ceilingTargetY);
  for (let dummy of dummies) {
    let topY = dummy.body.position.y - dummy.radius;
    if (topY < ceilingBottomY) {
      let newY = ceilingBottomY + dummy.radius + 2;
      Matter.Body.setPosition(dummy.body, { x: dummy.body.position.x, y: newY });
      Matter.Body.setVelocity(dummy.body, { x: dummy.body.velocity.x * 0.5, y: 5 });
    }
  }
}

function checkCeilingSquish() {
  if (isSweeping || dummies.length === 0) return;
  
  // Ceiling collision at the line baseline
  let ceilingBottomY = getCeilingCollisionY();
  let availableSpace = height - ceilingBottomY;
  
  // Find the largest dummy in the current pile
  let largestRadius = 0;
  for (let dummy of dummies) {
    if (dummy.radius > largestRadius) {
      largestRadius = dummy.radius;
    }
  }
  
  // Calculate minimum space needed: largest dummy diameter (2x radius) + compression tolerance
  // Adjust tolerance based on dummy count to balance difficulty
  let compressionTolerance = 20; // Increased base tolerance from 10 to 20 for varying screen sizes
  if (dummies.length > 200) {
    // Over 200 dummies: reduce tolerance to make game end sooner
    // At 200: +20px, at 300: +50px, at 400+: +80px
    let extraTolerance = Math.min((dummies.length - 200) * 0.3, 80);
    compressionTolerance = 20 + extraTolerance;
  }
  let minSpaceNeeded = (largestRadius * 2) + compressionTolerance;
  
  // Game over if there's not enough room for the largest dummy
  if (availableSpace <= minSpaceNeeded && ceilingY > 0) {
    let hasCompressed = false;
    for (let dummy of dummies) {
      let touchingCeiling = dummy.body.position.y - dummy.radius <= ceilingBottomY + 30;
      // Check if dummy is pushed to the ground (floor is at height + 25, so floor top is ~height)
      let atGround = dummy.body.position.y + dummy.radius >= height - 5;
      if (touchingCeiling && atGround) {
        hasCompressed = true;
      }
    }
    
    if (hasCompressed) {
      performSweep();
    }
  }
  
  // Enforce ceiling boundary and create blood on contact
  for (let dummy of dummies) {
    let topY = dummy.body.position.y - dummy.radius;
    
    if (topY < ceilingBottomY) {
      let penetration = ceilingBottomY - topY;
      
      // Find largest dummy radius to determine compression threshold
      let largestRadius = 0;
      for (let d of dummies) {
        if (d.radius > largestRadius) largestRadius = d.radius;
      }
      let minSpaceNeeded = (largestRadius * 2) + 20;
      
      // Create blood particles when ceiling touches dummy and space is tight
      if (penetration > 2 && availableSpace <= minSpaceNeeded) {
        if (Math.random() < 0.1) { // 10% chance per frame to avoid too many particles
          createBloodParticles(dummy.body.position.x, dummy.body.position.y);
        }
      }
      
      // Push dummy to just below the line, but don't push below ground
      let newY = ceilingBottomY + dummy.radius + 2;
      // Constrain so dummy bottom doesn't go below ground (floor top is at ~height)
      let maxY = height - dummy.radius - 5;
      newY = Math.min(newY, maxY);
      Matter.Body.setPosition(dummy.body, { x: dummy.body.position.x, y: newY });
      
      // Kill all velocity to prevent jitter/vibration
      Matter.Body.setVelocity(dummy.body, { x: dummy.body.velocity.x * 0.5, y: 0 });
      Matter.Body.setAngularVelocity(dummy.body, dummy.body.angularVelocity * 0.3);
    }
  }
}

function performSweep() {
  isSweeping = true;
  
  // Create shuffled copy of dummies array for randomized death order
  let shuffledDummies = [...dummies];
  for (let i = shuffledDummies.length - 1; i > 0; i--) {
    let j = Math.floor(Math.random() * (i + 1));
    [shuffledDummies[i], shuffledDummies[j]] = [shuffledDummies[j], shuffledDummies[i]];
  }
  
  // All dummies die and disappear immediately with instant blood particles
  for (let i = 0; i < shuffledDummies.length; i++) {
    let dummy = shuffledDummies[i];
    createBloodParticles(dummy.body.position.x, dummy.body.position.y);
  }
  
  // Remove all dummy bodies immediately from physics world (they disappear instantly)
  for (let dummy of dummies) {
    Matter.World.remove(world, dummy.body);
  }
  dummies = [];
  usedTraitCombos.clear(); // New run -> reset unique combo assignments

  // Always spawn a random dummy after sweep completes (game over auto-spawn)
  spawnAfterReset = true;

  // Begin waiting phase: let blood particles fade naturally, then raise ceiling
  waitingForBloodClear = true;
  bloodClearedAt = 0;
}

function createBloodParticles(x, y) {
  // Random blood colors: #FF3F2D, #DD1200, #D44B21, #ED0B0B, #BE1A1A
  const bloodColors = [
    [255, 63, 45],   // #FF3F2D
    [221, 18, 0],    // #DD1200
    [212, 75, 33],   // #D44B21
    [237, 11, 11],   // #ED0B0B
    [190, 26, 26]    // #BE1A1A
  ];
  
  // Vary particle count and spread area per explosion
  const particleCount = random(8, 15); // 8-15 particles per explosion
  const spreadArea = random(15, 35); // Vary explosion radius (15-35px)
  
  for (let i = 0; i < particleCount; i++) {
    // Random confetti-like directions (full 360 degrees)
    const angle = random(TWO_PI);
    const speed = random(0.5, 3.5); // Vary speed more
    
    bloodParticles.push({
      x: x + random(-spreadArea, spreadArea),
      y: y + random(-spreadArea, spreadArea),
      vx: cos(angle) * speed, // Shoot in all directions like confetti
      vy: sin(angle) * speed - random(0, 1.5), // Slight upward bias
      size: random(2, 7), // Slightly larger max size
      life: random(50, 70), // Vary lifetime too
      color: random(bloodColors) // Random blood shade
    });
  }
}

function resetGame() {
  // Reset game but stay in PLAY state
  console.log('Resetting game state');
  
  // If there are dummies, trigger death animation first
  if (dummies.length > 0) {
    spawnAfterReset = true; // spawn one random after reset completes
    performSweep(); // This will handle blood particles and cleanup
    return; // Let performSweep handle the full reset
  }
  
  // If no dummies, just reset ceiling
  spawnAfterReset = true; // ensure a post-reset spawn
  const targetY = 25;
  // If ceiling already at target, skip animation; else animate back in
  if (Math.abs(ceilingY - targetY) < 0.5) {
    ceilingY = targetY;
    if (ceiling) {
      Matter.Body.setPosition(ceiling, { x: width / 2, y: ceilingY });
    }
    // Spawn immediately since there's no animation
    if (spawnAfterReset) {
      spawnAfterReset = false;
      spawnOneRandomDummy();
    }
  } else {
    ceilingStartY = ceilingY; // Start from current position
    ceilingTargetY = targetY; // Target is original position - one smooth motion down
    ceilingAnimationStart = millis();
    ceilingAnimating = true;
    ceilingAnimationType = 'entry'; // Smooth return animation
  }
  // New per-round squish end condition
  setNewSquishThreshold();
  
  // Clear particles and flags
  isSweeping = false;
  bloodParticles = [];
  nextDummyId = 0;
  usedTraitCombos.clear(); // New run -> reset unique combo assignments
}

function resetToStart() {
  // Start fade-out of gameplay elements
  gameState = 'FADE_OUT_TO_START';
  window.gameState = 'FADE_OUT_TO_START';
  fadeStartTime = millis();
}

function drawTooltip(iconX, iconY, iconW, iconH) {
  if (!hoveredIcon) return;
  
  // Tooltip text based on hovered icon
  let tooltipText = '';
  switch(hoveredIcon) {
    case 'question': tooltipText = 'About'; break;
    case 'home': tooltipText = 'Home'; break;
    case 'addDummy': tooltipText = 'Custom Dummy'; break;
    case 'refresh': tooltipText = 'Refresh'; break;
    default: return;
  }
  
  // Measure text
  push();
  textFont('monospace'); // Match dummy popup font
  textSize(16); // Match dummy popup font size
  const padding = 10;
  const txtW = textWidth(tooltipText);
  const tooltipW = txtW + padding * 2;
  const tooltipH = 32;
  
  // Position tooltip centered below the icon
  let tooltipX = iconX + (iconW / 2) - (tooltipW / 2);
  let tooltipY = iconY + iconH + 8; // 8px below icon
  
  // Keep tooltip on screen
  if (tooltipX < 5) tooltipX = 5;
  if (tooltipX + tooltipW > width - 5) tooltipX = width - tooltipW - 5;
  if (tooltipY + tooltipH > height - 5) tooltipY = iconY - tooltipH - 8; // Show above if no space below
  
  // Draw white background with more rounded corners (match popup style)
  fill(255); // White background
  noStroke();
  rect(tooltipX, tooltipY, tooltipW, tooltipH, 10); // More rounded (10px radius)
  
  // Draw text in #706854 (match dummy popup color)
  fill('#706854');
  textAlign(LEFT, CENTER);
  text(tooltipText, tooltipX + padding, tooltipY + tooltipH / 2);
  pop();
}

function draw() {
  clear();
  
  // Sync gameState with window.gameState (set by HTML button)
  if (window.gameState) {
    gameState = window.gameState;
  }
  
  // Start fade if signaled by HTML button
  if (window.startFadeNow) {
    fadeStartTime = millis();
    window.startFadeNow = false;
    // Reset ceiling to start position above screen
    ceilingStartY = -300;
    ceilingY = -300;
    // Clear any leftover spawn flags from previous game
    spawnAfterReset = false;
  }
  
  // Calculate fade out opacity
  if (gameState === 'FADE_OUT') {
    let elapsed = millis() - fadeStartTime;
    opacity = map(elapsed, 0, 1000, 255, 0);
    
    // Hide start button if it exists (in case custom dummy flow triggered transition)
    const startBtn = document.getElementById('startBtn');
    if (startBtn && startBtn.style.display !== 'none') {
      startBtn.style.transition = 'opacity 1s';
      startBtn.style.opacity = '0';
      setTimeout(() => {
        startBtn.style.display = 'none';
      }, 1000);
    }
    
    if (elapsed >= 1000) {
      gameState = 'PLAY';
      window.gameState = 'PLAY';
      opacity = 0;
  // Start refresh icon fade-in and ceiling slide-in animation
      refreshFadeStartTime = millis();
      refreshOpacity = 0;
      // Ceiling is already at -300 from fade start
      ceilingY = ceilingStartY; // Start ceiling above screen
      ceilingAnimationStart = millis();
      ceilingAnimating = true;
      ceilingAnimationType = 'entry'; // Gentle entry animation
  lastCeilingChangeTime = millis(); // record movement start
      // New per-round squish end condition
      setNewSquishThreshold();
      
      // Start instruction text animation (only on START → PLAY)
      showInstructions = true;
      instructionStartTime = millis();
      instructionOpacity = 0;
      
      // If a custom dummy was requested during transition, spawn it shortly after entering PLAY
      setTimeout(() => {
        if (engine && world) {
          if (pendingCustomDummy) {
            // Custom start: only spawn custom, do NOT spawn extra random
            spawnCustomDummy(pendingCustomDummy);
            pendingCustomDummy = null;
            // Clear spawnAfterReset flag to prevent random dummy from spawning after ceiling animation
            spawnAfterReset = false;
          } else {
            // Normal start via Start button: spawn one random dummy
            spawnOneRandomDummy();
          }
        }
      }, 120);
    }
  }
  
  // Calculate refresh icon fade-in opacity (when entering PLAY state)
  if (gameState === 'PLAY') {
    let elapsed = millis() - refreshFadeStartTime;
    refreshOpacity = constrain(map(elapsed, 0, 1000, 0, 255), 0, 255);
    
    // Animate instruction text (fade in, hold 5s, fade out)
    if (showInstructions) {
      let instrElapsed = millis() - instructionStartTime;
      if (instrElapsed < 500) {
        // Fade in over 500ms
        instructionOpacity = map(instrElapsed, 0, 500, 0, 255);
      } else if (instrElapsed < 4500) {
        // Hold for 4 seconds
        instructionOpacity = 255;
      } else if (instrElapsed < 5000) {
        // Fade out over 500ms
        instructionOpacity = map(instrElapsed, 4500, 5000, 255, 0);
      } else {
        // Done
        showInstructions = false;
        instructionOpacity = 0;
      }
    }
    
    // Animate ceiling with linear motion and snap at the end
  if (ceilingAnimating) {
      let animElapsed = millis() - ceilingAnimationStart;
      let duration = ceilingAnimationType === 'entry' ? 1500 : 800; // Slower entry, faster drops
      let progress = constrain(animElapsed / duration, 0, 1);
      
      if (progress < 1) {
        // Apply smooth ease-in-out for fluid motion (cubic easing)
        let easedProgress;
        if (progress < 0.5) {
          // Ease in: first half - cubic acceleration
          easedProgress = 4 * progress * progress * progress;
        } else {
          // Ease out: second half - cubic deceleration
          let t = progress - 1;
          easedProgress = 1 + 4 * t * t * t;
        }
        
        // Calculate target position with easing
        let targetY = lerp(ceilingStartY, ceilingTargetY, easedProgress);
        
        // Calculate velocity based on change per frame (deltaTime approach)
        // Assuming 60fps, each frame is ~16.67ms
        let velocityY = (targetY - ceilingY) * 60; // pixels per second
        
        // Update ceiling position and velocity
        ceilingY = targetY;
        
        if (ceiling) {
          // Set velocity first so physics engine can handle collisions smoothly
          Matter.Body.setVelocity(ceiling, { x: 0, y: velocityY });
          Matter.Body.setPosition(ceiling, { x: width / 2, y: ceilingY });
        }
      } else {
        // Animation complete - stop immediately at target with no bounce
        ceilingAnimating = false;
        ceilingY = ceilingTargetY;
        
        if (ceiling) {
          Matter.Body.setVelocity(ceiling, { x: 0, y: 0 });
          Matter.Body.setPosition(ceiling, { x: width / 2, y: ceilingY });
        }
        
        // Trigger pending sweep now that ceiling finished descending
        if (pendingSweepAfterCeiling) {
          pendingSweepAfterCeiling = false;
          performSweep();
        }
        // record movement end
        lastCeilingChangeTime = millis();
      }
    }
    
    // Backup: end if too many dummies overall (independent of ceiling height)
    if (dummies.length >= 450 && !isSweeping && !pendingSweepAfterCeiling) {
      console.log('Game over: 450+ dummies reached');
      if (ceilingAnimating) {
        // Wait for ceiling to finish squishing them
        pendingSweepAfterCeiling = true;
      } else {
        performSweep();
      }
    }

    // Primary: packedness by overlap + "no visible room" to spawn (checked at intervals)
    if (!isSweeping && !pendingSweepAfterCeiling && dummies.length >= Math.min(PACKED_MIN_COUNT, STATIC_PACKED_MIN_COUNT)) {
      const now = millis();
      if (now - lastPackedCheckTime >= PACKED_CHECK_INTERVAL) {
        lastPackedCheckTime = now;
        const { avgCover, heavyShare } = computePackedness(dummies);
        const noRoom = !hasSpawnRoom(dummies);
        
        // Calculate available space ratio (0=fully compressed, 1=ceiling at top)
        const ceilingBottomY = getCeilingCollisionY();
        const availableSpace = height - ceilingBottomY;
        const maxSpace = height - getCeilingCollisionY(-300); // max when ceiling at start position
        const spaceRatio = constrain(availableSpace / maxSpace, 0, 1);
        
        // INVERTED scaling based on available space:
        // - More space (ceiling high) = LOWER thresholds (end sooner, ~40 fewer dummies allowed)
        // - Less space (ceiling low) = HIGHER thresholds (allow much more packing/overlap)
        // When ceiling is HIGH (spaceRatio ≈ 1): use 0.45 avg, 0.50 share (end earlier)
        // When ceiling is LOW (spaceRatio ≈ 0.3): use 0.70 avg, 0.70 share (allow dense packing)
        const avgThresh = lerp(0.70, 0.45, spaceRatio);
        const shareThresh = lerp(0.70, 0.50, spaceRatio);
        
        // Static-ceiling adjustment (further tightening if no movement for a while)
        const staticFor = now - (lastCeilingChangeTime || 0);
        const isStatic = staticFor >= CEILING_STATIC_TIGHTEN_MS;
        const finalAvgThresh = isStatic ? Math.max(avgThresh - 0.10, 0.45) : avgThresh;
        const finalShareThresh = isStatic ? Math.max(shareThresh - 0.10, 0.50) : shareThresh;
        
        // End condition logic:
        // - If static: end when (avg/heavy) OR (noRoom)
        // - If not static: end only when BOTH avg/heavy AND noRoom
        const staticEnd = (avgCover >= finalAvgThresh && heavyShare >= finalShareThresh) || noRoom;
        const movingEnd = (avgCover >= finalAvgThresh && heavyShare >= finalShareThresh) && noRoom;
        if (isStatic ? staticEnd : movingEnd) {
          console.log('Game over: packed (space=', nf(spaceRatio, 0, 2), ', avgCover=', nf(avgCover, 0, 2), '/', nf(finalAvgThresh, 0, 2), ', heavyShare=', nf(heavyShare, 0, 2), '/', nf(finalShareThresh, 0, 2), ', noRoom=', noRoom, ')');
          if (ceilingAnimating) {
            // Wait for ceiling to finish squishing them
            pendingSweepAfterCeiling = true;
          } else {
            performSweep();
          }
        }
      }
    }
    
    // Removed ceiling-proximity backup trigger to rely on unified packedness/no-room definition
  }
  
  // Fade out gameplay elements when returning to start
  if (gameState === 'FADE_OUT_TO_START') {
    let elapsed = millis() - fadeStartTime;
    refreshOpacity = map(elapsed, 0, 1000, 255, 0);
    
    if (elapsed >= 1000) {
      // Clean up and transition to FADE_IN
      gameState = 'FADE_IN';
      window.gameState = 'FADE_IN';
      fadeStartTime = millis();
      opacity = 0;
      refreshOpacity = 0;
      
      // Reset instruction animation state
      showInstructions = false;
      instructionOpacity = 0;
      
      // Reset physics
      for (let dummy of dummies) {
        Matter.World.remove(world, dummy.body);
      }
      dummies = [];
      usedTraitCombos.clear(); // Going home -> reset unique combo assignments
  ceilingY = -300; // Reset to start position (will animate down on next play)
      Matter.Body.setPosition(ceiling, { x: width / 2, y: ceilingY });
      isSweeping = false;
      bloodParticles = [];
      nextDummyId = 0;
      
      // Show the start button with fade
      const startBtn = document.getElementById('startBtn');
      if (startBtn) {
        startBtn.style.display = 'flex';
        startBtn.style.opacity = '0';
        startBtn.style.transition = 'opacity 1s';
        setTimeout(() => {
          startBtn.style.opacity = '1';
        }, 10);
      }
      
      // Reset eyes to center
      setupEyes();
    }
  }
  
  // Calculate fade-in opacity (when returning to START from PLAY)
  if (gameState === 'FADE_IN') {
    let elapsed = millis() - fadeStartTime;
    opacity = map(elapsed, 0, 1000, 0, 255);
    
    if (elapsed >= 1000) {
      gameState = 'START';
      window.gameState = 'START';
      opacity = 255;
    }
  }
  
  // Update and draw based on game state
  if (gameState === 'START') {
    drawStartScreen();
    updateEyes();
  } else if (gameState === 'FADE_IN') {
    // Draw background normally
    drawBackgrounds();
    
    // Update and draw eyes with fade-in
    updateEyes();
    push();
    tint(255, opacity);
    drawEyes();
    pop();
    
    // Apply white particles (always visible, never fade)
    drawTopBlurAndNoise();
    
    // Draw the logo with fade-in (use global locked dimensions)
    push();
    tint(255, opacity);
    if (logoImg && logoImg.width > 0 && logoWidth !== null && logoLocked) {
      const x = width / 2 - logoWidth / 2;
      const y = height * 0.2 - logoHeight / 2;
      image(logoImg, x, y, logoWidth, logoHeight);
    }
    pop();
    
    // Draw top-left icon normally (no fade)
    if (iconImg && iconImg.width > 0) {
      const iconW = ICON_MAX_W;
      const aspect = iconImg.height / iconImg.width;
      const iconH = iconW * aspect;
      const qY = ICON_Y + QUESTION_Y_OFFSET;
      image(iconImg, ICON_X, qY, iconW, iconH);
    }
    
    // Draw add-dummy icon at top-right (always visible, no fade)
    if (addDummyImg && addDummyImg.width > 0) {
      const addW = ADD_MAX_W;
      const addAspect = addDummyImg.height / addDummyImg.width;
      const addH = addW * addAspect;
      const addX = width - REFRESH_X - addW - 3;
      // Match gameplay positioning vertically
      let questionMarkH = 0;
      if (iconImg && iconImg.width > 0) {
        const qW = ICON_MAX_W;
        const qAspect = iconImg.height / iconImg.width;
        questionMarkH = qW * qAspect;
      }
      const addY = ICON_Y + (questionMarkH / 2) - (addH / 2) - 5;
      image(addDummyImg, addX, addY, addW, addH);
      window.__addDummyRectStart = { x: addX, y: addY, w: addW, h: addH };
    }
  } else if (gameState === 'FADE_OUT') {
    // Draw background normally
    drawBackgrounds();
    
    // Update and draw eyes with fade
    updateEyes();
    push();
    tint(255, opacity);
    drawEyes();
    pop();
    
    // Apply top blur with noise under icons
    drawTopBlurAndNoise();
    
    // Draw the logo with fade (use global locked dimensions)
    push();
    tint(255, opacity);
    if (logoImg && logoImg.width > 0 && logoWidth !== null && logoLocked) {
      const x = width / 2 - logoWidth / 2;
      const y = height * 0.2 - logoHeight / 2;
      image(logoImg, x, y, logoWidth, logoHeight);
    }
    pop();
    
    // Draw top-left icon normally (no fade)
    if (iconImg && iconImg.width > 0) {
      const iconW = ICON_MAX_W;
      const aspect = iconImg.height / iconImg.width;
      const iconH = iconW * aspect;
      const qY = ICON_Y + QUESTION_Y_OFFSET;
      image(iconImg, ICON_X, qY, iconW, iconH);
    }
    
    // Draw add-dummy icon at top-right (always visible, no fade)
    if (addDummyImg && addDummyImg.width > 0) {
      const addW = ADD_MAX_W;
      const addAspect = addDummyImg.height / addDummyImg.width;
      const addH = addW * addAspect;
      const addX = width - REFRESH_X - addW - 3;
      // Match gameplay positioning vertically
      let questionMarkH = 0;
      if (iconImg && iconImg.width > 0) {
        const qW = ICON_MAX_W;
        const qAspect = iconImg.height / iconImg.width;
        questionMarkH = qW * qAspect;
      }
      const addY = ICON_Y + (questionMarkH / 2) - (addH / 2) - 5;
      image(addDummyImg, addX, addY, addW, addH);
      window.__addDummyRectStart = { x: addX, y: addY, w: addW, h: addH };
    }
  } else if (gameState === 'FADE_OUT_TO_START') {
    // Draw game with fading UI elements (particles already drawn inside drawGame)
    drawGame();
  } else {
    drawGame();
  }

  // Draw help popup overlay on top of any screen
  if (isHelpOpen) {
    filter(BLUR, 1);
    
    // Draw centered popup and cache rects
    if (helpPopupEl) {
      // Use DOM SVG element for crisp rendering; cache rect and position OK overlay
      try {
        const rect = helpPopupEl.getBoundingClientRect();
        lastPopupRect = { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
        // Position OK overlay near bottom center of the popup
        if (helpOkEl) {
          // Target ~12% of popup width, then reduce to ~42% of base (add another 0.85) and lower min clamp for visibility
          // 0.80 * 0.85^4 ≈ 0.354
          const baseOk = Math.min(rect.width * 0.12, 140);
          const okW = Math.max(baseOk * 0.80 * 0.85 * 0.85 * 0.85 * 0.85, 48);
          helpOkEl.style.width = okW + 'px';
          helpOkEl.style.height = 'auto';
          helpOkEl.style.left = (rect.left + rect.width / 2) + 'px';
          helpOkEl.style.top = (rect.top + rect.height * 0.88 - 8) + 'px'; // Move up 8 pixels
          helpOkEl.style.transform = 'translate(-50%, -50%)';
          // Update lastOkRect based on actual layout box
          const okRect = helpOkEl.getBoundingClientRect();
          lastOkRect = { x: okRect.left, y: okRect.top, w: okRect.width, h: okRect.height };
        }
      } catch {}
    } else if (helpPopupImg && helpPopupImg.width > 0) {
      const maxW = width * 0.8;
      const maxH = height * 0.8;
      // Remove scale cap to allow scaling up on larger screens
      const scale = Math.min(maxW / helpPopupImg.width, maxH / helpPopupImg.height);
      const popW = helpPopupImg.width * scale;
      const popH = helpPopupImg.height * scale;
      const popX = (width - popW) / 2;
      const popY = (height - popH) / 2;
      
      // Enable smooth rendering for better quality when scaling
      push();
      imageMode(CORNER);
      smooth();
      image(helpPopupImg, popX, popY, popW, popH);
      pop();
      
      lastPopupRect = { x: popX, y: popY, w: popW, h: popH };

      // Draw OK icon near bottom center (moved up ~5px) and set exact click rect
      if (helpOkImg && helpOkImg.width > 0) {
        const okBaseW = helpOkImg.width;
        const okBaseH = helpOkImg.height;
        // Scale OK to a reasonable size relative to popup
        const okW = Math.min(popW * 0.18, okBaseW * scale);
        const okH = okW * (okBaseH / okBaseW);
        const okX = popX + (popW - okW) / 2;
        const okY = popY + popH - okH - Math.floor(popH * 0.08) - 9; // raise by ~9px total
        // Hover detection
        const overOk = mouseX >= okX && mouseX <= okX + okW && mouseY >= okY && mouseY <= okY + okH;
        if (overOk && helpOkImgWhite && helpOkImgWhite.width > 0) {
          image(helpOkImgWhite, okX, okY, okW, okH);
        } else {
          image(helpOkImg, okX, okY, okW, okH);
        }
        lastOkRect = { x: okX, y: okY, w: okW, h: okH };
      }
    }
    // Ensure DOM layering reflects popup state every frame (in case of external CSS changes)
    updateHelpOverlayLayering();
  }
  // Draw Add Dummy popup card (canvas) under the HTML inputs
  if (isAddDummyOpen) {
    // Apply blur to entire screen
    filter(BLUR, 1);
    
    // Determine popup size from frame image if available (increased to 140% of previous size)
    let popW, popH;
    if (popupBlankImg && popupBlankImg.width > 0) {
      // Increased popup size: 370 * 1.4 = 518
      const maxW = Math.min(518, Math.floor(width * 0.7) + 10);
      const scale = maxW / popupBlankImg.width;
      popW = Math.floor(popupBlankImg.width * scale);
      popH = Math.floor(popupBlankImg.height * scale);
    } else {
      popW = Math.min(518, Math.floor(width * 0.7) + 10);
      popH = Math.min(392, Math.floor(height * 0.7)); // 280 * 1.4 = 392
    }
    const popX = Math.floor((width - popW) / 2);
    const popY = Math.floor((height - popH) / 2);
    lastAddPopupRect = { x: popX, y: popY, w: popW, h: popH };

    push();
    // Background frame SVG
    if (popupBlankImg && popupBlankImg.width > 0) {
      image(popupBlankImg, popX, popY, popW, popH);
    } else {
      // Fallback colored card
      noStroke();
      fill('#F7F0DE');
      rect(popX, popY, popW, popH, 14);
    }

    // Title and labels in #706854 monospace (bigger fonts, better spacing)
    fill('#706854');
    textFont('monospace');
    textAlign(CENTER, TOP);
    // Title: 130% increase from original 18 = 23.4, then 20% bigger than labels
    textSize(28); // Labels will be 23, title 20% bigger = 27.6 ≈ 28
  textStyle(BOLD);
    text('Create Custom Dummy', popX + popW / 2, popY + Math.floor(popH * 0.12) + 10); // Moved down 10px
  textStyle(NORMAL);

    // Horizontal label/input alignment rows (increased spacing, moved down)
    const labelX = popX + Math.floor(popW * 0.14);
    const startY = popY + Math.floor(popH * 0.30) + 10; // Moved down 10px
    const rowGap = Math.floor(popH * 0.14); // Increased from 0.10
    const labelW = Math.floor(popW * 0.24);

    textAlign(LEFT, TOP);
    textSize(23); // 130% increase: 18 * 1.3 = 23.4 ≈ 23
    // Draw labels
    text('Name', labelX, startY);
    text('Age', labelX, startY + rowGap);
    text('Occupation', labelX, startY + 2 * rowGap);
    pop();
  }
  // Keep add-dummy inputs aligned with popup rect if open
  if (isAddDummyOpen && lastAddPopupRect) {
    positionAddDummyInputs(lastAddPopupRect);
  }
  // Also ensure base layering when popup is not open
  if (!isHelpOpen) updateHelpOverlayLayering();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  // Recalculate responsive UI scaling (unlock and allow logo recalculation on resize)
  logoCalculated = false;
  logoLocked = false;
  calculateResponsiveUI();
  setupEyes();
  
  // Update physics boundaries
  if (floor && leftWall && rightWall && ceiling) {
    Matter.Body.setPosition(floor, { x: width / 2, y: height + 25 });
    Matter.Body.setPosition(leftWall, { x: -50, y: height / 2 });
    Matter.Body.setPosition(rightWall, { x: width + 50, y: height / 2 });
    Matter.Body.setPosition(ceiling, { x: width / 2, y: ceilingY });
  }
}


