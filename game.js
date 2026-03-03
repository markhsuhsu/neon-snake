/* ═══════════════════════════════════════════════════════
   Neon Snake — Game Engine
   ═══════════════════════════════════════════════════════ */

// ── Constants ──
const GRID_SIZE = 20;
const COLS = 24;
const ROWS = 24;
const CANVAS_SIZE = GRID_SIZE * COLS; // 480
const BASE_SPEED = 140; // ms per tick
const SPEED_INCREMENT = 2; // ms faster per food
const MIN_SPEED = 50;
const POINTS_PER_FOOD = 10;
const BONUS_THRESHOLD = 5; // every N foods, bonus multiplier
const LEADERBOARD_KEY = 'neon_snake_leaderboard';
const MAX_LEADERBOARD = 10;

// ── Direction Enum ──
const DIR = {
    UP: { x: 0, y: -1 },
    DOWN: { x: 0, y: 1 },
    LEFT: { x: -1, y: 0 },
    RIGHT: { x: 1, y: 0 },
};

// ── DOM Refs ──
const $ = (id) => document.getElementById(id);
const screens = {
    start: $('start-screen'),
    game: $('game-screen'),
    over: $('gameover-screen'),
    board: $('leaderboard-screen'),
};
const canvas = $('game-canvas');
const ctx = canvas.getContext('2d');
canvas.width = CANVAS_SIZE;
canvas.height = CANVAS_SIZE;

// ── Audio Context (lazy init) ──
let audioCtx = null;
function getAudioCtx() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    return audioCtx;
}

function playTone(freq, duration, type = 'square', volume = 0.12) {
    try {
        const ac = getAudioCtx();
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(volume, ac.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start();
        osc.stop(ac.currentTime + duration);
    } catch (e) { /* silent fail */ }
}

function sfxEat() {
    playTone(880, 0.08, 'square', 0.1);
    setTimeout(() => playTone(1100, 0.1, 'square', 0.08), 60);
}

function sfxBonus() {
    playTone(660, 0.06);
    setTimeout(() => playTone(880, 0.06), 70);
    setTimeout(() => playTone(1320, 0.12), 140);
}

function sfxDie() {
    playTone(220, 0.3, 'sawtooth', 0.15);
    setTimeout(() => playTone(110, 0.4, 'sawtooth', 0.1), 150);
}

// ── Game State ──
let snake, direction, nextDirection, food, specialFood;
let score, foodCount, speed, gameLoop, isPaused, isRunning;
let playerName = 'Player';

// ── Screen Management ──
function showScreen(name) {
    Object.values(screens).forEach((s) => s.classList.remove('active'));
    screens[name].classList.add('active');
    // Re-trigger animation
    screens[name].style.animation = 'none';
    screens[name].offsetHeight; // reflow
    screens[name].style.animation = '';
}

// ── Leaderboard ──
function getLeaderboard() {
    try {
        return JSON.parse(localStorage.getItem(LEADERBOARD_KEY)) || [];
    } catch {
        return [];
    }
}

function saveScore(name, score, length) {
    const board = getLeaderboard();
    board.push({
        name: name || 'Player',
        score,
        length,
        date: new Date().toLocaleDateString('zh-Hant'),
    });
    board.sort((a, b) => b.score - a.score || b.length - a.length);
    if (board.length > MAX_LEADERBOARD) board.length = MAX_LEADERBOARD;
    localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(board));
    return board;
}

function renderLeaderboard() {
    const board = getLeaderboard();
    const tbody = $('leaderboard-body');
    const noRec = $('no-records');

    if (board.length === 0) {
        tbody.innerHTML = '';
        noRec.classList.remove('hidden');
        return;
    }

    noRec.classList.add('hidden');
    tbody.innerHTML = board
        .map(
            (entry, i) => `
        <tr>
            <td>${i + 1}</td>
            <td>${escapeHtml(entry.name)}</td>
            <td class="score-cell">${entry.score.toLocaleString()}</td>
            <td>${entry.length}</td>
            <td>${entry.date}</td>
        </tr>
    `
        )
        .join('');
}

function escapeHtml(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
}

function getBestScore() {
    const board = getLeaderboard();
    return board.length > 0 ? board[0].score : 0;
}

// ── Snake Init ──
function initGame() {
    const midX = Math.floor(COLS / 2);
    const midY = Math.floor(ROWS / 2);
    snake = [
        { x: midX, y: midY },
        { x: midX - 1, y: midY },
        { x: midX - 2, y: midY },
    ];
    direction = DIR.RIGHT;
    nextDirection = DIR.RIGHT;
    score = 0;
    foodCount = 0;
    speed = BASE_SPEED;
    isPaused = false;
    isRunning = true;
    specialFood = null;

    spawnFood();
    updateHUD();
    $('hud-best').textContent = getBestScore();
    $('pause-overlay').classList.add('hidden');
}

// ── Food ──
function spawnFood() {
    let pos;
    do {
        pos = {
            x: Math.floor(Math.random() * COLS),
            y: Math.floor(Math.random() * ROWS),
        };
    } while (isOnSnake(pos) || (specialFood && pos.x === specialFood.x && pos.y === specialFood.y));
    food = pos;
}

function spawnSpecialFood() {
    let pos;
    do {
        pos = {
            x: Math.floor(Math.random() * COLS),
            y: Math.floor(Math.random() * ROWS),
        };
    } while (isOnSnake(pos) || (pos.x === food.x && pos.y === food.y));
    specialFood = { ...pos, ttl: 60 }; // ticks until disappear
}

function isOnSnake(pos) {
    return snake.some((s) => s.x === pos.x && s.y === pos.y);
}

// ── Update ──
function update() {
    if (isPaused || !isRunning) return;

    direction = nextDirection;

    const head = {
        x: snake[0].x + direction.x,
        y: snake[0].y + direction.y,
    };

    // Wall collision
    if (head.x < 0 || head.x >= COLS || head.y < 0 || head.y >= ROWS) {
        gameOver();
        return;
    }

    // Self collision
    if (isOnSnake(head)) {
        gameOver();
        return;
    }

    snake.unshift(head);

    // Check food
    let ate = false;
    if (head.x === food.x && head.y === food.y) {
        foodCount++;
        score += POINTS_PER_FOOD;
        speed = Math.max(MIN_SPEED, BASE_SPEED - foodCount * SPEED_INCREMENT);
        restartLoop();
        sfxEat();
        spawnFood();
        ate = true;

        // Chance for special food
        if (foodCount % BONUS_THRESHOLD === 0 && !specialFood) {
            spawnSpecialFood();
        }
    }

    // Check special food
    if (specialFood && head.x === specialFood.x && head.y === specialFood.y) {
        score += POINTS_PER_FOOD * 5;
        sfxBonus();
        specialFood = null;
        ate = true;
    }

    if (!ate) {
        snake.pop();
    }

    // Decay special food
    if (specialFood) {
        specialFood.ttl--;
        if (specialFood.ttl <= 0) specialFood = null;
    }

    updateHUD();
    draw();
}

function updateHUD() {
    $('hud-score').textContent = score;
    $('hud-length').textContent = snake.length;
}

// ── Render ──
function draw() {
    // Clear
    ctx.fillStyle = '#0d0d22';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    // Grid lines (subtle)
    ctx.strokeStyle = 'rgba(255,255,255,0.025)';
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= COLS; i++) {
        ctx.beginPath();
        ctx.moveTo(i * GRID_SIZE, 0);
        ctx.lineTo(i * GRID_SIZE, CANVAS_SIZE);
        ctx.stroke();
    }
    for (let j = 0; j <= ROWS; j++) {
        ctx.beginPath();
        ctx.moveTo(0, j * GRID_SIZE);
        ctx.lineTo(CANVAS_SIZE, j * GRID_SIZE);
        ctx.stroke();
    }

    // Food
    drawFood(food.x, food.y, '#39ff14', 'rgba(57,255,20,0.3)');

    // Special food
    if (specialFood) {
        const pulse = 0.7 + 0.3 * Math.sin(Date.now() / 120);
        ctx.globalAlpha = pulse;
        drawFood(specialFood.x, specialFood.y, '#ffe600', 'rgba(255,230,0,0.4)');
        ctx.globalAlpha = 1;

        // Star shape
        const cx = specialFood.x * GRID_SIZE + GRID_SIZE / 2;
        const cy = specialFood.y * GRID_SIZE + GRID_SIZE / 2;
        ctx.fillStyle = '#ffe600';
        ctx.font = `${GRID_SIZE * 0.7}px serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('★', cx, cy);
    }

    // Snake
    const len = snake.length;
    snake.forEach((seg, i) => {
        const t = i / Math.max(len - 1, 1);
        const r = lerp(0, 180, t);
        const g = lerp(240, 50, t);
        const b = lerp(255, 220, t);
        const color = `rgb(${r},${g},${b})`;

        const padding = 1;
        const x = seg.x * GRID_SIZE + padding;
        const y = seg.y * GRID_SIZE + padding;
        const size = GRID_SIZE - padding * 2;

        // Glow
        if (i === 0) {
            ctx.shadowColor = 'rgba(0,240,255,0.6)';
            ctx.shadowBlur = 12;
        } else {
            ctx.shadowColor = `rgba(${r},${g},${b},0.3)`;
            ctx.shadowBlur = 6;
        }

        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(x, y, size, size, i === 0 ? 6 : 3);
        ctx.fill();

        // Eyes on head
        if (i === 0) {
            ctx.shadowBlur = 0;
            drawEyes(seg, direction);
        }
    });

    ctx.shadowBlur = 0;
}

function drawFood(fx, fy, color, glowColor) {
    const cx = fx * GRID_SIZE + GRID_SIZE / 2;
    const cy = fy * GRID_SIZE + GRID_SIZE / 2;
    const radius = GRID_SIZE * 0.35;

    ctx.shadowColor = glowColor;
    ctx.shadowBlur = 15;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
}

function drawEyes(head, dir) {
    const cx = head.x * GRID_SIZE + GRID_SIZE / 2;
    const cy = head.y * GRID_SIZE + GRID_SIZE / 2;
    const eyeOffset = 4;
    const eyeR = 2.5;
    const pupilR = 1.2;

    let e1, e2;
    if (dir === DIR.RIGHT) {
        e1 = { x: cx + 4, y: cy - eyeOffset };
        e2 = { x: cx + 4, y: cy + eyeOffset };
    } else if (dir === DIR.LEFT) {
        e1 = { x: cx - 4, y: cy - eyeOffset };
        e2 = { x: cx - 4, y: cy + eyeOffset };
    } else if (dir === DIR.UP) {
        e1 = { x: cx - eyeOffset, y: cy - 4 };
        e2 = { x: cx + eyeOffset, y: cy - 4 };
    } else {
        e1 = { x: cx - eyeOffset, y: cy + 4 };
        e2 = { x: cx + eyeOffset, y: cy + 4 };
    }

    // Eye white
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(e1.x, e1.y, eyeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(e2.x, e2.y, eyeR, 0, Math.PI * 2);
    ctx.fill();

    // Pupil
    ctx.fillStyle = '#0a0a1a';
    ctx.beginPath();
    ctx.arc(e1.x + dir.x * 0.8, e1.y + dir.y * 0.8, pupilR, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(e2.x + dir.x * 0.8, e2.y + dir.y * 0.8, pupilR, 0, Math.PI * 2);
    ctx.fill();
}

function lerp(a, b, t) {
    return Math.round(a + (b - a) * t);
}

// ── Game Loop ──
function startLoop() {
    gameLoop = setInterval(update, speed);
}

function stopLoop() {
    clearInterval(gameLoop);
}

function restartLoop() {
    stopLoop();
    startLoop();
}

// ── Game Over ──
function gameOver() {
    isRunning = false;
    stopLoop();
    sfxDie();

    // Flash effect
    ctx.fillStyle = 'rgba(255,45,149,0.3)';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    const prevBest = getBestScore();
    const board = saveScore(playerName, score, snake.length);
    const isNewRecord = score > prevBest && score > 0;

    $('final-score').textContent = score;
    if (isNewRecord) {
        $('new-record').classList.remove('hidden');
    } else {
        $('new-record').classList.add('hidden');
    }

    setTimeout(() => showScreen('over'), 600);
}

// ── Input ──
function handleDirection(newDir) {
    // Prevent 180° turn
    if (newDir.x + direction.x === 0 && newDir.y + direction.y === 0) return;
    nextDirection = newDir;
}

document.addEventListener('keydown', (e) => {
    if (screens.game.classList.contains('active')) {
        switch (e.key) {
            case 'ArrowUp':
            case 'w':
            case 'W':
                e.preventDefault();
                handleDirection(DIR.UP);
                break;
            case 'ArrowDown':
            case 's':
            case 'S':
                e.preventDefault();
                handleDirection(DIR.DOWN);
                break;
            case 'ArrowLeft':
            case 'a':
            case 'A':
                e.preventDefault();
                handleDirection(DIR.LEFT);
                break;
            case 'ArrowRight':
            case 'd':
            case 'D':
                e.preventDefault();
                handleDirection(DIR.RIGHT);
                break;
            case ' ':
                e.preventDefault();
                togglePause();
                break;
            case 'Escape':
                e.preventDefault();
                if (isRunning) {
                    isRunning = false;
                    stopLoop();
                    showScreen('start');
                }
                break;
        }
    }

    // Enter on start screen
    if (screens.start.classList.contains('active') && e.key === 'Enter') {
        startGame();
    }
});

// ── Touch / Swipe ──
let touchStartX = 0;
let touchStartY = 0;

canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const t = e.touches[0];
    touchStartX = t.clientX;
    touchStartY = t.clientY;
}, { passive: false });

canvas.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

canvas.addEventListener('touchend', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;
    const minSwipe = 20;

    if (Math.abs(dx) < minSwipe && Math.abs(dy) < minSwipe) return;

    if (Math.abs(dx) > Math.abs(dy)) {
        handleDirection(dx > 0 ? DIR.RIGHT : DIR.LEFT);
    } else {
        handleDirection(dy > 0 ? DIR.DOWN : DIR.UP);
    }
}, { passive: false });

// ── Pause ──
function togglePause() {
    if (!isRunning) return;
    isPaused = !isPaused;
    $('pause-overlay').classList.toggle('hidden', !isPaused);
}

// ── Start Game ──
function startGame() {
    playerName = $('player-name').value.trim() || 'Player';
    initGame();
    showScreen('game');
    draw();
    startLoop();
}

// ── Button Bindings ──
$('btn-start').addEventListener('click', startGame);

$('btn-leaderboard').addEventListener('click', () => {
    renderLeaderboard();
    showScreen('board');
});

$('btn-retry').addEventListener('click', startGame);

$('btn-go-leaderboard').addEventListener('click', () => {
    renderLeaderboard();
    showScreen('board');
});

$('btn-go-home').addEventListener('click', () => showScreen('start'));

$('btn-back-home').addEventListener('click', () => showScreen('start'));

$('btn-clear-scores').addEventListener('click', () => {
    if (confirm('確定要清除所有排行紀錄嗎？')) {
        localStorage.removeItem(LEADERBOARD_KEY);
        renderLeaderboard();
    }
});

// ── D-Pad Bindings (Mobile) ──
function bindDpad(id, dir) {
    const btn = $(id);
    if (!btn) return;
    // Use touchstart for instant response on mobile
    btn.addEventListener('touchstart', (e) => {
        e.preventDefault();
        handleDirection(dir);
    }, { passive: false });
    btn.addEventListener('click', () => handleDirection(dir));
}

bindDpad('dpad-up', DIR.UP);
bindDpad('dpad-down', DIR.DOWN);
bindDpad('dpad-left', DIR.LEFT);
bindDpad('dpad-right', DIR.RIGHT);

$('dpad-pause').addEventListener('touchstart', (e) => {
    e.preventDefault();
    togglePause();
}, { passive: false });
$('dpad-pause').addEventListener('click', togglePause);

// ── Pause overlay tap to resume ──
$('pause-overlay').addEventListener('click', () => {
    if (isPaused) togglePause();
});

// ── Prevent iOS rubber-band scroll globally ──
document.addEventListener('touchmove', (e) => {
    if (!e.target.closest('#leaderboard-table-wrapper') && !e.target.closest('.input-group')) {
        e.preventDefault();
    }
}, { passive: false });

// ── Responsive Canvas ──
function resizeCanvas() {
    // Account for HUD (~60px), D-Pad (~180px on mobile), safe areas
    const safeTop = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0;
    const safeBottom = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom')) || 0;
    const isMobile = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
    const dpadSpace = isMobile ? 200 : 0;
    const hudSpace = 80;
    const padding = 48;
    const availableHeight = window.innerHeight - safeTop - safeBottom - hudSpace - dpadSpace - padding;
    const availableWidth = window.innerWidth - padding;
    const maxSize = Math.min(availableWidth, availableHeight, 480);
    const size = Math.max(Math.floor(maxSize / GRID_SIZE) * GRID_SIZE, GRID_SIZE * 10);
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
}

window.addEventListener('resize', resizeCanvas);
window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 100));
resizeCanvas();

// ── Initial Draw ──
showScreen('start');
