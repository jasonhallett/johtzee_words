/* Johtzee Words — 7 letter-dice edition
   Rules basis: Winning Moves’ Yahtzee Words (12 boxes; upper 2-6-letter words with 45-point bonus;
   lower: One/Two/Three Words, All Consonants, All Vowels (and/or Y), YAHTZEE (7-letter word)=50 (+100 bonuses), Chance).
   This build lets players type the words they’re scoring; ★ is wild (0 pts) and can stand for any letter.
*/

let isMuted = false;
let glowInterval;

// --- Sounds (re-using your original assets) ---
function playSound(name) {
  if (isMuted) return;
  const map = {
    welcome: "sounds/welcome.mp3",
    "audio-dice-1": "sounds/dice-roll-1.mp3",
    "audio-dice-2": "sounds/dice-roll-2.mp3",
    "audio-dice-3": "sounds/dice-roll-3.mp3",
    "audio-dice-4": "sounds/dice-roll-4.mp3",
    "audio-dice-5": "sounds/dice-roll-5.mp3",
    gameover: "sounds/gameover.mp3",
  };
  const file = map[name];
  if (!file) return;
  try {
    const a = new Audio(file);
    a.play().catch(()=>{});
  } catch(e) {}
}

// --- Letter values (Scrabble-like, easy to retune if you get the official die values) ---
const LETTER_VALUES = {
  A:1,B:3,C:3,D:2,E:1,F:4,G:2,H:4,I:1,J:8,K:5,L:1,M:3,N:1,O:1,P:3,Q:10,R:1,S:1,T:1,U:1,V:4,W:4,X:8,Y:4,Z:10
};
const STAR_CHAR = "★";

// --- Seven physical dice (faces). Replace with official mapping anytime. ---
const DICE_FACES = [
  ["A","E","I","O","U",STAR_CHAR],
  ["N","R","T","L","S","D"],
  ["M","P","B","C","H","G"],
  ["Y","W","K","F","V",STAR_CHAR],
  ["A","E","I","O","U","Y"],
  ["R","S","T","L","N","D"],
  ["J","Q","X","Z","C",STAR_CHAR]
];

// --- Game state ---
const UPPER_CATS = ["2-Letter Word","3-Letter Word","4-Letter Word","5-Letter Word","6-Letter Word"];
const LOWER_CATS = [
  "One Word","Two Words","Three Words",
  "All Consonants","All Vowels (and/or Y)",
  "YAHTZEE (7-Letter Word)"
];
const FINAL_CATS = ["Chance"]; // shows under lower for UI convenience

let players = [];
let gameHistory = [];
let currentPlayerIndex = 0;

let currentDice = new Array(7).fill({ch:"", val:0}); // [{ch:'A',val:1},...]
let heldDice   = new Array(7).fill(false);
let rollCount = 0;
let rolling = false;

let wordsChosen = [];            // the words the player typed for this turn
let yahtzeeCelebratedThisTurn = false;

const $ = sel => document.querySelector(sel);

// Helpers
const isVowel = ch => ["A","E","I","O","U"].includes(ch);
const isY     = ch => ch === "Y";
const sum = arr => arr.reduce((a,b)=>a+b,0);
const letterVal = ch => ch === STAR_CHAR ? 0 : (LETTER_VALUES[ch] || 0);

const letterCounts = diceArr => {
  const m = Object.create(null);
  diceArr.forEach(d => {
    const ch = d.ch;
    m[ch] = (m[ch]||0)+1;
  });
  return m;
};

// UI helpers
function cycleGlow() {
  clearInterval(glowInterval);
  const possibleButtons = document.querySelectorAll('#category-buttons button.possible');
  if (possibleButtons.length === 0) return;
  let currentIndex = 0;
  function setGlow(){
    possibleButtons.forEach(btn=>btn.classList.remove('glow-active'));
    possibleButtons[currentIndex].classList.add('glow-active');
    currentIndex = (currentIndex+1) % possibleButtons.length;
  }
  setGlow();
  glowInterval = setInterval(setGlow, 800);
}

// Dice rendering
function drawDie(face){
  const dieDiv = document.createElement('div');
  dieDiv.className = 'die';
  const letter = document.createElement('div');
  letter.className = 'letter';
  letter.textContent = face.ch || "";
  const sub = document.createElement('div');
  sub.className = 'subval';
  sub.textContent = face.ch === STAR_CHAR ? "0" : (face.val || 0);
  dieDiv.appendChild(letter);
  dieDiv.appendChild(sub);
  return dieDiv;
}
function renderDice(){
  const diceDisplay = $("#dice-display");
  const player = players[currentPlayerIndex];
  if (player) diceDisplay.classList.toggle('large-dice', player.needsLargeDice);

  diceDisplay.innerHTML = "";
  for (let i=0;i<7;i++){
    const wrap = document.createElement('div');
    wrap.className = 'die';
    if (heldDice[i]) wrap.classList.add('held');
    if (rolling && !heldDice[i]) wrap.classList.add('rolling');
    const face = drawDie(currentDice[i]);
    wrap.appendChild(face);
    wrap.onclick = () => toggleHold(i);
    diceDisplay.appendChild(wrap);
  }
}

// Words panel
function parseWordsInput(){
  const raw = ($("#words-input").value || "").toUpperCase();
  const parts = raw
    .split(/[, ]+/)
    .map(w => w.replace(/[^A-Z]/g,""))
    .filter(Boolean);
  return parts;
}

function canBuildFromDice(words){
  // Count needed letters; allow ★ to stand in for anything (0 value).
  const need = Object.create(null);
  words.forEach(w => {
    [...w].forEach(ch => need[ch] = (need[ch]||0)+1);
  });

  const have = letterCounts(currentDice);
  const stars = have[STAR_CHAR] || 0;
  let starLeft = stars;

  for (const [ch, qty] of Object.entries(need)){
    const haveQty = have[ch] || 0;
    if (haveQty >= qty) continue;
    const short = qty - haveQty;
    starLeft -= short;
    if (starLeft < 0) return false;
  }
  return true;
}

function wordsScore(words){
  let total = 0;
  words.forEach(w => { for (const ch of w) total += letterVal(ch); });
  return total;
}

function updateWordsStatus(valid, msg){
  const s = $("#words-status");
  s.style.color = valid ? "#8aff8a" : "#ffb3b3";
  s.textContent = msg || "";
}

// Category scoring (depends on wordsChosen + dice)
function calcCategoryScore(category, player){
  const allDiceVal = sum(currentDice.map(d => d.val));
  switch(category){
    // Upper section: exactly N-letter word; score sum of letter values for that word
    case "2-Letter Word":
    case "3-Letter Word":
    case "4-Letter Word":
    case "5-Letter Word":
    case "6-Letter Word":{
      const needLen = parseInt(category[0],10); // 2 / 3 / 4 / 5 / 6
      const candidate = wordsChosen.find(w => w.length === needLen);
      return candidate && canBuildFromDice([candidate]) ? wordsScore([candidate]) : 0;
    }
    case "One Word":{
      const w = wordsChosen.length === 1 ? wordsChosen[0] : null;
      return w && canBuildFromDice([w]) ? wordsScore([w]) : 0;
    }
    case "Two Words":{
      const ws = wordsChosen.length === 2 ? wordsChosen : null;
      return ws && canBuildFromDice(ws) ? wordsScore(ws) : 0;
    }
    case "Three Words":{
      const ws = wordsChosen.length === 3 ? wordsChosen : null;
      return ws && canBuildFromDice(ws) ? wordsScore(ws) : 0;
    }
    case "All Consonants":{
      // All seven must be consonants; Y counts as consonant here; ★ may stand in
      const letters = currentDice.map(d => d.ch).filter(Boolean);
      return letters.every(ch => ch===STAR_CHAR || (!isVowel(ch) && ch!=="")) ? 25 : 0;
    }
    case "All Vowels (and/or Y)":
    {
      // All seven must be vowels or Y; ★ may stand in
      const letters = currentDice.map(d => d.ch).filter(Boolean);
      return letters.every(ch => ch===STAR_CHAR || isVowel(ch) || isY(ch)) ? 35 : 0;
    }
    case "YAHTZEE (7-Letter Word)":
    {
      const w7 = wordsChosen.length === 1 && wordsChosen[0].length === 7 ? wordsChosen[0] : null;
      return w7 && canBuildFromDice([w7]) ? 50 : 0;
    }
    case "Chance":
      return allDiceVal;
    default: return 0;
  }
}

// Apply score & state transitions
function applyScore(playerIdx, category, score){
  const player = players[playerIdx];

  // Yahtzee Words bonus (+100 for additional 7-letter words after first 50)
  if (category === "YAHTZEE (7-Letter Word)"){
    if (player.scores[category] === 50 && score === 50){
      player.johtzeeBonusCount = (player.johtzeeBonusCount || 0) + 1; // +100 shown on card
    }
  }

  player.scores[category] = score;
  player.usedCategories.add(category);

  const li = document.createElement("li");
  li.textContent = `${player.name} scored ${score} in ${category}`;
  $("#history-log").prepend(li);

  const totalCats = UPPER_CATS.length + LOWER_CATS.length + FINAL_CATS.length; // 12
  if (players.every(p => p.usedCategories.size === totalCats)) endGame();
  else nextTurn();
}

// Rendering scorecards
function renderScorecards(){
  const container = $("#scorecard-container");
  const featuredContainer = $("#current-player-card-column");
  container.innerHTML = "";

  const existingFeaturedCard = featuredContainer.querySelector('.scorecard');
  const existingLogButtons = featuredContainer.querySelector('#log-buttons');
  if (existingFeaturedCard) existingFeaturedCard.remove();
  if (existingLogButtons) existingLogButtons.remove();

  if (players.length === 0) return;

  players.forEach((player, index) => {
    const div = document.createElement("div");
    div.className = "scorecard";
    div.dataset.playerIndex = index;
    div.innerHTML = `<h3>${player.name}</h3>`;

    // Upper section
    let upperSubtotal = 0;
    UPPER_CATS.forEach(cat => {
      const val = player.scores[cat] ?? "-";
      if (typeof player.scores[cat] === "number") upperSubtotal += player.scores[cat];
      div.innerHTML += `<div class="score-row"><span>${cat}</span><span>${val}</span></div>`;
    });

    const upperBonus = upperSubtotal >= 45 ? 35 : 0;
    div.innerHTML += `<div class="score-row line-separator"><strong>Upper Total</strong><span>${upperSubtotal}</span></div>`;
    div.innerHTML += `<div class="score-row line-separator"><strong>Upper Bonus</strong><span>${upperBonus}</span></div>`;

    // Lower section
    LOWER_CATS.forEach(cat => {
      const val = player.scores[cat] ?? "-";
      if (cat === "YAHTZEE (7-Letter Word)"){
        const bonusPts = (player.johtzeeBonusCount || 0) * 100;
        div.innerHTML += `<div class="score-row"><span>${cat}</span><span>${val}</span></div>`;
        div.innerHTML += `<div class="score-row"><strong>Yahtzee Bonus</strong><span>${bonusPts}</span></div>`;
      } else {
        div.innerHTML += `<div class="score-row"><span>${cat}</span><span>${val}</span></div>`;
      }
    });

    // Chance + Total
    const chanceVal = player.scores["Chance"] ?? "-";
    const totalScore = (() => {
      const base = Object.values(player.scores).reduce((a,b)=>a + (b||0),0);
      return base + upperBonus + ((player.johtzeeBonusCount||0)*100);
    })();

    div.innerHTML += `<div class="score-row line-separator"><span>Chance</span><span>${chanceVal}</span></div>`;
    div.innerHTML += `<div class="score-row"><strong>Total</strong><span>${totalScore}</span></div>`;

    if (index === currentPlayerIndex){
      const featuredCard = div.cloneNode(true);
      featuredCard.classList.add("featured-card");
      featuredContainer.appendChild(featuredCard);

      const logButtonsDiv = document.createElement('div');
      logButtonsDiv.id = 'log-buttons';
      logButtonsDiv.innerHTML = `
        <button id="view-score-log">Score Log</button>
        <button id="view-game-log">Game History</button>
        <button id="mute-button">🔊</button>
      `;
      featuredContainer.appendChild(logButtonsDiv);

      logButtonsDiv.querySelector("#view-score-log").addEventListener("click", () => {
        const content = `<ul>${$("#history-log").innerHTML}</ul>`;
        openModal("Current Score Log", content);
      });
      logButtonsDiv.querySelector("#view-game-log").addEventListener("click", () => {
        let content = '<ul>';
        if (gameHistory.length === 0){ content += '<li>No completed games yet.</li>'; }
        else {
          gameHistory.forEach((g,i)=>{
            const scoreText = g.scores.map(s => `${s.name}: ${s.score}`).join(', ');
            content += `<li><strong>Game ${i+1}:</strong> ${scoreText} (Winner: ${g.winner.name})</li>`;
          });
        }
        content += '</ul>';
        openModal("Game History", content);
      });
      logButtonsDiv.querySelector("#mute-button").addEventListener("click", ()=>{
        isMuted = !isMuted;
        logButtonsDiv.querySelector("#mute-button").textContent = isMuted ? '🔇' : '🔊';
      });
    } else {
      container.appendChild(div);
    }
  });
}

// Category button rendering
function renderCategoryButtons(){
  clearInterval(glowInterval);
  const div = $("#category-buttons");
  const player = players[currentPlayerIndex];
  div.classList.toggle('ai-turn', player && player.isAI);
  div.innerHTML = "";
  if (players.length === 0 || rollCount === 0) return;

  const rows = [UPPER_CATS, LOWER_CATS, FINAL_CATS];
  rows.forEach(cats => {
    const row = document.createElement('div');
    row.className = 'button-row';
    cats.forEach(cat => {
      if (!player.usedCategories.has(cat)){
        const btn = document.createElement('button');
        const score = calcCategoryScore(cat, player);
        btn.textContent = `${cat} (${score})`;
        if (score > 0 || cat === "Chance") btn.classList.add('possible');
        btn.onclick = () => applyScore(currentPlayerIndex, cat, score); // allow 0 to scratch
        row.appendChild(btn);
      }
    });
    if (row.children.length) div.appendChild(row);
  });

  const availableButtons = Array.from(div.querySelectorAll('button.possible'));
  if (availableButtons.length > 0) cycleGlow();
}

// Turn / game flow
function updateStatusDisplays(){
  const rc = document.getElementById("roll-counter");
  if (rc) rc.textContent = `Roll ${rollCount}/3`;
  const turnTitle = document.getElementById("turn-title-display");
  if (players[currentPlayerIndex]) turnTitle.textContent = `${players[currentPlayerIndex].name}'s Turn`;
  else turnTitle.textContent = "";
}
function animateTurnTitle(){
  const t = document.getElementById("turn-title-display");
  t.classList.remove('animate-turn'); void t.offsetWidth; t.classList.add('animate-turn');
}
function openModal(title, html, showGameButtons=false){
  document.getElementById("modal-title").textContent = title;
  document.getElementById("modal-body").innerHTML = html;
  document.getElementById("game-over-buttons").style.display = showGameButtons ? 'flex' : 'none';
  document.getElementById("modal-close-btn").style.display = showGameButtons ? 'none' : 'block';
  document.getElementById("log-modal").style.display = "flex";
}
function closeModal(){ document.getElementById("log-modal").style.display = "none"; }

// Players
function renderPlayerList(){
  const list = document.getElementById("player-list");
  list.innerHTML = "";
  players.forEach((p,i)=>{
    const row = document.createElement("div");
    row.className = 'player-list-item';
    const name = document.createElement('span');
    name.textContent = p.name;
    row.appendChild(name);

    const del = document.createElement('button');
    del.className = "delete-dice-button";
    del.textContent = " ";
    del.onclick = () => { players.splice(i,1); renderPlayerList(); renderScorecards(); updateStartButtonState(); };
    row.appendChild(del);
    list.appendChild(row);
  });
  updateStartButtonState();
}
function updateStartButtonState(){
  const hasHuman = players.some(p => !p.isAI);
  document.getElementById("start-game").disabled = !hasHuman;
}
function addPlayer(){
  const input = document.getElementById("player-name");
  const name = input.value.trim();
  if (!name) return;
  const needsLargeDice = document.getElementById("large-dice-checkbox").checked;
  players.push({ name, scores:{}, usedCategories:new Set(), johtzeeBonusCount:0, isAI:false, needsLargeDice });
  input.value = ""; document.getElementById("large-dice-checkbox").checked = false;
  renderPlayerList(); renderScorecards(); updateStartButtonState();
}

// Start / next / end
function startNewRound(){
  document.querySelectorAll('audio').forEach(a=>{a.play();a.pause();});
  document.getElementById("setup-section").style.display = "none";
  document.getElementById("game-ui").style.display = "block";
  document.querySelector(".container").style.maxWidth = '1200px';

  const logoSetup = document.getElementById('johtzee-logo-setup');
  const logoGame = document.getElementById('johtzee-logo-game');
  if (logoSetup) logoSetup.style.display = 'none';
  if (logoGame)  logoGame.style.display = 'block';

  players.forEach(p => { p.scores={}; p.usedCategories=new Set(); p.johtzeeBonusCount=0; });
  currentPlayerIndex = 0;
  document.getElementById("history-log").innerHTML = "";
  closeModal();
  nextTurn(true);
}

function rollDice(){
  clearInterval(glowInterval);
  if (rolling || rollCount >= 3) return;
  rolling = true; rollCount++;

  const unheld = heldDice.filter(h => !h).length || 7;
  const soundKey = `audio-dice-${Math.min(unheld,5)}`;
  playSound(soundKey);

  document.getElementById("roll-button").disabled = true;

  let anim = 0;
  const iv = setInterval(()=>{
    for (let i=0;i<7;i++){
      if (!heldDice[i]){
        const faces = DICE_FACES[i];
        const pick = faces[Math.floor(Math.random()*faces.length)];
        currentDice[i] = { ch: pick, val: letterVal(pick) };
      }
    }
    renderDice();
    anim++;
    if (anim > 8){
      clearInterval(iv);
      rolling = false;
      updateStatusDisplays();
      renderCategoryButtons();
      document.getElementById("roll-button").disabled = (rollCount >= 3);
    }
  },100);
}

function toggleHold(i){
  if (rollCount > 0 && !rolling){ heldDice[i] = !heldDice[i]; renderDice(); }
}

function nextTurn(first=false){
  if (!first) currentPlayerIndex = (currentPlayerIndex + 1) % players.length;
  rollCount = 0;
  currentDice = new Array(7).fill({ch:"",val:0});
  heldDice.fill(false);
  yahtzeeCelebratedThisTurn = false;
  wordsChosen = [];
  document.getElementById("words-input").value = "";
  updateWordsStatus(true,"");
  document.getElementById("roll-button").disabled = false;
  renderDice(); renderScorecards(); updateStatusDisplays(); animateTurnTitle(); renderCategoryButtons();
}

function endGame(){
  let gameResult = { scores: [] };
  let winner = { score: -1, name: "" };
  let scoreListHTML = `<ul>`;
  players.forEach(p=>{
    const upperSubtotal = UPPER_CATS.reduce((s,c)=>s+(p.scores[c]||0),0);
    const upperBonus = upperSubtotal >= 45 ? 35 : 0;
    const score = Object.values(p.scores).reduce((a,b)=>a+(b||0),0) + upperBonus + ((p.johtzeeBonusCount||0)*100);
    gameResult.scores.push({ name: p.name, score });
    scoreListHTML += `<li>${p.name}: <strong>${score}</strong> points</li>`;
    if (score > winner.score) winner = { name: p.name, score };
  });
  scoreListHTML += `</ul>`;
  gameResult.winner = winner; gameHistory.push(gameResult);

  const contentHTML = `
    <div style="text-align:center;">
      <h3 style="color:#fff;">The game is over!</h3>
      <p style="font-size:1.2rem;font-weight:bold;color:#ffd700;">Congratulations to the winner: ${winner.name}!</p>
      <p style="font-size:1.1rem;color:#fff;">Final Scores:</p>
      ${scoreListHTML}
    </div>
  `;
  playSound('gameover');
  openModal("Game Over", contentHTML, true);
}

function resetToSetup(){
  document.getElementById("game-ui").style.display = "none";
  document.getElementById("setup-section").style.display = "block";
  document.querySelector(".container").style.maxWidth = '540px';
  const logoSetup = document.getElementById('johtzee-logo-setup');
  const logoGame = document.getElementById('johtzee-logo-game');
  if (logoGame)  logoGame.style.display = 'none';
  if (logoSetup) logoSetup.style.display = 'block';
  players = []; gameHistory = [];
  renderPlayerList(); renderScorecards(); closeModal(); updateStartButtonState();
}

// --- DOM boot ---
document.addEventListener("DOMContentLoaded", ()=>{
  let firstInteraction = true;
  document.body.addEventListener('click', ()=>{
    if (firstInteraction && !isMuted){ playSound("welcome"); firstInteraction = false; }
  }, { once: true });

  const logoSetup = document.getElementById('johtzee-logo-setup');
  if (logoSetup) logoSetup.classList.add('logo-animate-in');
  const versionDisplay = document.getElementById('version-display');
  if (versionDisplay) versionDisplay.textContent = `v${GAME_VERSION}`;

  document.getElementById("add-player").addEventListener("click", addPlayer);
  document.getElementById("start-game").addEventListener("click", startNewRound);
  document.getElementById("roll-button").addEventListener("click", rollDice);

  document.getElementById("apply-words").addEventListener("click", ()=>{
    const proposed = (function(){
      const raw = (document.getElementById("words-input").value || "").toUpperCase();
      const parts = raw.split(/[, ]+/).map(w => w.replace(/[^A-Z]/g,"")).filter(Boolean);
      return parts;
    })();
    if (proposed.length === 0){
      wordsChosen = [];
      updateWordsStatus(false, "Enter 1–3 words to score word categories, or use Chance.");
      renderCategoryButtons();
      return;
    }
    if (!canBuildFromDice(proposed)){
      wordsChosen = [];
      updateWordsStatus(false, "Those letters can’t all be built from your dice (remember ★ is wild).");
    } else {
      wordsChosen = proposed;
      updateWordsStatus(true, `Using: ${wordsChosen.join("  ·  ")} (total ${wordsScore(wordsChosen)} pts)`);
    }
    renderCategoryButtons();
  });

  document.getElementById("modal-close-btn").addEventListener("click", closeModal);
  document.getElementById("log-modal").addEventListener("click", (e)=>{ if (e.target === e.currentTarget) closeModal(); });

  // initial setup state
  resetToSetup();
  document.getElementById("start-game").disabled = true;
});
