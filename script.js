/* ==========================================================
   LoL Item Guesser — game logic
   Data Dragon patch used for images: 16.13.1 (Summoner's Rift only)
   ========================================================== */

const PATCH = '16.13.1';
const IMG_BASE = `https://ddragon.leagueoflegends.com/cdn/${PATCH}/img/item/`;

const DIFFICULTIES = {
  bronze:     { label: 'Bronze',     coverage: 0.50 },
  emerald:    { label: 'Emerald',    coverage: 0.75 },
  challenger: { label: 'Challenger', coverage: 0.90 },
};

const HIGHSCORE_KEY = 'lolItemGuesser.highscores.v1';

// Hidden cheat code. Typing this into the guess box and submitting
// reveals the current item's name without ending the run or scoring.
const SECRET_KEY = 'iddqd';

/* ---------------- DOM refs ---------------- */
const menuScreen   = document.getElementById('menuScreen');
const gameScreen    = document.getElementById('gameScreen');
const liveScore     = document.getElementById('liveScore');
const currentScoreVal = document.getElementById('currentScoreVal');
const currentBestVal  = document.getElementById('currentBestVal');
const liveDifficultyLabel = document.getElementById('liveDifficultyLabel');

const gameRankPill  = document.getElementById('gameRankPill');
const gameStreak    = document.getElementById('gameStreak');

const itemCanvas    = document.getElementById('itemCanvas');
const ctx           = itemCanvas.getContext('2d');

const guessForm      = document.getElementById('guessForm');
const guessInput      = document.getElementById('guessInput');
const guessFeedback   = document.getElementById('guessFeedback');
const autocompleteList = document.getElementById('autocompleteList');
const quitBtn          = document.getElementById('quitBtn');

const resultModal    = document.getElementById('resultModal');
const modalEyebrow    = document.getElementById('modalEyebrow');
const modalTitle       = document.getElementById('modalTitle');
const modalItemImg      = document.getElementById('modalItemImg');
const modalItemName      = document.getElementById('modalItemName');
const modalScore          = document.getElementById('modalScore');
const modalDifficulty      = document.getElementById('modalDifficulty');
const modalBest              = document.getElementById('modalBest');
const modalNewBest             = document.getElementById('modalNewBest');
const modalRetry                = document.getElementById('modalRetry');
const modalMenu                  = document.getElementById('modalMenu');

/* ---------------- State ---------------- */
let highscores = loadHighscores();
let state = {
  difficulty: null,
  score: 0,
  streak: 0,
  usedIds: [],
  currentItem: null,
  locked: false, // true while transitioning between rounds / round is over
};

/* ---------------- Highscore persistence ---------------- */
function loadHighscores() {
  try {
    const raw = localStorage.getItem(HIGHSCORE_KEY);
    if (!raw) return { bronze: 0, emerald: 0, challenger: 0 };
    const parsed = JSON.parse(raw);
    return {
      bronze: Number(parsed.bronze) || 0,
      emerald: Number(parsed.emerald) || 0,
      challenger: Number(parsed.challenger) || 0,
    };
  } catch (e) {
    return { bronze: 0, emerald: 0, challenger: 0 };
  }
}

function saveHighscores() {
  try {
    localStorage.setItem(HIGHSCORE_KEY, JSON.stringify(highscores));
  } catch (e) {
    // localStorage unavailable (private mode, etc). Fail silently.
  }
}

function renderMenuBests() {
  document.querySelectorAll('[data-best]').forEach((el) => {
    const key = el.getAttribute('data-best');
    el.textContent = highscores[key] ?? 0;
  });
}

/* ---------------- Utility ---------------- */
function normalizeGuess(str) {
  return str
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // strip accents
    .replace(/[^a-z0-9]/g, '');       // strip spaces, punctuation, apostrophes
}

function pickNextItem() {
  if (state.usedIds.length >= ITEMS.length) {
    state.usedIds = []; // exhausted the pool — reshuffle by clearing history
  }
  let candidate;
  do {
    candidate = ITEMS[Math.floor(Math.random() * ITEMS.length)];
  } while (state.usedIds.includes(candidate.id));
  state.usedIds.push(candidate.id);
  return candidate;
}

function itemImageUrl(item) {
  return `${IMG_BASE}${item.id}.png`;
}

/* ---------------- Canvas rendering ---------------- */
function drawObscuredItem(item, coverage) {
  const size = itemCanvas.width;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);

  const img = new Image();
  img.onload = () => {
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    applyMask(coverage, size);
  };
  img.onerror = () => {
    // Broken image link — skip this item and grab another so the run isn't blocked.
    state.currentItem = pickNextItem();
    drawObscuredItem(state.currentItem, coverage);
  };
  img.src = itemImageUrl(item);
}

function applyMask(coverage, size) {
  const splitX = size * coverage;
  const featherW = Math.max(10, size * 0.035);

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, Math.max(0, splitX - featherW), size);

  const grad = ctx.createLinearGradient(splitX - featherW, 0, splitX + featherW, 0);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(splitX - featherW, 0, featherW * 2, size);
}

/* ---------------- Screen transitions ---------------- */
function showMenu() {
  menuScreen.hidden = false;
  gameScreen.hidden = true;
  liveScore.hidden = true;
  resultModal.hidden = true;
  renderMenuBests();
}

function showGame() {
  menuScreen.hidden = true;
  gameScreen.hidden = false;
  liveScore.hidden = false;
  resultModal.hidden = true;
}

/* ---------------- Run lifecycle ---------------- */
function startRun(difficulty) {
  if (!DIFFICULTIES[difficulty]) {
    console.warn(`Unknown difficulty "${difficulty}", returning to menu.`);
    showMenu();
    return;
  }
  state.difficulty = difficulty;
  state.score = 0;
  state.streak = 0;
  state.usedIds = [];
  state.locked = false;

  const conf = DIFFICULTIES[difficulty];
  gameRankPill.textContent = conf.label;
  gameRankPill.className = `game-rank-pill rank-${difficulty}`;
  liveDifficultyLabel.textContent = conf.label;

  updateScoreHud();
  showGame();
  nextRound();
}

function nextRound() {
  state.locked = false;
  state.currentItem = pickNextItem();
  guessInput.value = '';
  guessInput.classList.remove('correct', 'wrong');
  guessFeedback.textContent = '\u00A0';
  gameStreak.textContent = state.streak;
  closeAutocomplete();
  drawObscuredItem(state.currentItem, DIFFICULTIES[state.difficulty].coverage);
  guessInput.focus();
}

function updateScoreHud() {
  currentScoreVal.textContent = state.score;
  currentBestVal.textContent = highscores[state.difficulty] ?? 0;
}

function handleCorrectGuess() {
  state.score += 100;
  state.streak += 1;
  guessInput.classList.add('correct');
  guessFeedback.textContent = 'Correct! +100';
  updateScoreHud();
  state.locked = true;
  setTimeout(nextRound, 700);
}

function handleWrongGuess() {
  guessInput.classList.add('wrong');
  state.locked = true;
  setTimeout(() => endRun(false), 450);
}

function handleReveal() {
  guessFeedback.textContent = `Psst... it's "${state.currentItem.name}"`;
  guessInput.value = '';
  closeAutocomplete();
}

function endRun(forfeited) {
  const difficulty = state.difficulty;
  const isNewBest = state.score > (highscores[difficulty] ?? 0);
  if (isNewBest) {
    highscores[difficulty] = state.score;
    saveHighscores();
  }

  modalEyebrow.textContent = forfeited ? 'Run forfeited' : 'Run over';
  modalTitle.textContent = forfeited
    ? 'Ended early'
    : (state.score === 0 ? 'Tough break!' : 'So close!');
  modalItemImg.src = itemImageUrl(state.currentItem);
  modalItemImg.alt = state.currentItem.name;
  modalItemName.textContent = state.currentItem.name;
  modalScore.textContent = state.score;
  modalDifficulty.textContent = DIFFICULTIES[difficulty].label;
  modalBest.textContent = highscores[difficulty];
  modalNewBest.hidden = !isNewBest;

  resultModal.hidden = false;
}

/* ---------------- Autocomplete ---------------- */
let acIndex = -1;

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getAutocompleteMatches(rawQuery) {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return [];
  const qNorm = normalizeGuess(rawQuery);

  const starts = [];
  const contains = [];
  for (const item of ITEMS) {
    const nameLower = item.name.toLowerCase();
    const nameNorm = normalizeGuess(item.name);
    if (nameLower.startsWith(q) || nameNorm.startsWith(qNorm)) {
      starts.push(item);
    } else if (nameLower.includes(q) || nameNorm.includes(qNorm)) {
      contains.push(item);
    }
  }
  return [...starts, ...contains].slice(0, 8);
}

function highlightMatch(name, rawQuery) {
  const q = rawQuery.trim();
  if (!q) return escapeHtml(name);
  const idx = name.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return escapeHtml(name);
  const before = name.slice(0, idx);
  const match = name.slice(idx, idx + q.length);
  const after = name.slice(idx + q.length);
  return `${escapeHtml(before)}<mark>${escapeHtml(match)}</mark>${escapeHtml(after)}`;
}

function renderAutocomplete(rawQuery) {
  const matches = getAutocompleteMatches(rawQuery);
  autocompleteList.innerHTML = '';
  acIndex = -1;

  if (!rawQuery.trim() || matches.length === 0) {
    closeAutocomplete();
    return;
  }

  matches.forEach((item, i) => {
    const li = document.createElement('li');
    li.className = 'autocomplete-item';
    li.id = `ac-item-${i}`;
    li.setAttribute('role', 'option');
    li.innerHTML = highlightMatch(item.name, rawQuery);
    // mousedown (not click) fires before the input's blur handler,
    // so the selection registers before the list gets closed on blur.
    li.addEventListener('mousedown', (e) => {
      e.preventDefault();
      selectAutocompleteItem(item.name);
    });
    autocompleteList.appendChild(li);
  });

  autocompleteList.hidden = false;
  guessInput.setAttribute('aria-expanded', 'true');
}

function closeAutocomplete() {
  autocompleteList.hidden = true;
  autocompleteList.innerHTML = '';
  acIndex = -1;
  guessInput.removeAttribute('aria-activedescendant');
  guessInput.setAttribute('aria-expanded', 'false');
}

function selectAutocompleteItem(name) {
  guessInput.value = name;
  closeAutocomplete();
  guessInput.focus();
}

function setActiveIndex(newIndex) {
  const items = autocompleteList.querySelectorAll('.autocomplete-item');
  if (items.length === 0) return;
  items.forEach((el) => el.classList.remove('active'));
  acIndex = ((newIndex % items.length) + items.length) % items.length;
  const activeEl = items[acIndex];
  activeEl.classList.add('active');
  activeEl.scrollIntoView({ block: 'nearest' });
  guessInput.setAttribute('aria-activedescendant', activeEl.id);
}


document.querySelectorAll('.diff-card').forEach((card) => {
  card.addEventListener('click', () => {
    startRun(card.getAttribute('data-difficulty'));
  });
});

guessInput.addEventListener('input', () => {
  if (state.locked) return;
  renderAutocomplete(guessInput.value);
});

guessInput.addEventListener('keydown', (e) => {
  if (autocompleteList.hidden) return;
  const items = autocompleteList.querySelectorAll('.autocomplete-item');
  if (items.length === 0) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    setActiveIndex(acIndex + 1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    setActiveIndex(acIndex - 1);
  } else if (e.key === 'Enter') {
    if (acIndex >= 0) {
      // A suggestion is highlighted — fill it in but let the player
      // confirm with a second Enter / the Guess button, same as
      // other online guessing games.
      e.preventDefault();
      selectAutocompleteItem(items[acIndex].textContent);
    } else {
      closeAutocomplete();
    }
  } else if (e.key === 'Escape') {
    closeAutocomplete();
  }
});

guessInput.addEventListener('blur', () => {
  // Delay so a suggestion's mousedown handler still fires first.
  setTimeout(closeAutocomplete, 120);
});

guessForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (state.locked || !state.currentItem) return;

  const raw = guessInput.value;
  const normalized = normalizeGuess(raw);
  if (!normalized) return;

  closeAutocomplete();

  if (normalized === SECRET_KEY) {
    handleReveal();
    return;
  }

  if (normalized === normalizeGuess(state.currentItem.name)) {
    handleCorrectGuess();
  } else {
    handleWrongGuess();
  }
});

quitBtn.addEventListener('click', () => {
  if (!state.currentItem) return;
  state.locked = true;
  endRun(true);
});

modalRetry.addEventListener('click', () => {
  startRun(state.difficulty);
});

modalMenu.addEventListener('click', () => {
  showMenu();
});

/* ---------------- Init ---------------- */
showMenu();
