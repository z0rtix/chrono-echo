const canvas = document.querySelector('#game');
const ctx = canvas.getContext('2d', { alpha: false });
const $ = (selector) => document.querySelector(selector);
const statusEl = $('#status'), timerEl = $('#timer'), timerFill = $('#timer-fill');
const timerWrap=$('.timer-wrap'),hintEl=$('#hint'),screen=$('#screen'),gameShell=$('.game-shell');
const startButton = $('#start-button'), rogueButton=$('#rogue-button'), levelLabel = $('#level-label'), echoSlotsEl = $('#echo-slots'), exitMapButton = $('#exit-map');
const quarkEl = $('#quarks'), chronosLog = $('#chronos-log'), screenTitle = $('#screen-title');
const screenCopy = $('#screen-copy'), perkChoices = $('#perk-choices'), winFlash = $('#win-flash');
const WORLD={width:1200,height:700},FIXED_DT=1/60,PLAYER={w:24,h:44},MAX_DEATHS=5;
const PlayerState=Object.freeze({IDLE:'Idle',RUN:'Run',JUMP:'Jump',FALL:'Fall',DEAD:'Dead'});
const BIOMES=[{key:'tech',name:'ТехОтсек'},{key:'guard',name:'Охранный периметр'},{key:'toxic',name:'Зона Распада'},{key:'core',name:'Ядро'}];
const PHYSICS = { accX: 1.2, maxVx: 5, frictionX: .78, gravity: .45, fastFallGravity: .75, jumpForce: -10.5, maxVy: 12 };
const PERKS = [
  { id: 'time', name: 'Темпоральное расширение', text: '+3 секунды к времени петли' },
  { id: 'drift', name: 'Квантовый дрифт', text: '+15% к скорости бега Кая' },
  { id: 'echo', name: 'Тройное отражение', text: 'Открывает третий слот Эхо' },
  { id: 'mass', name: 'Стабилизатор массы', text: 'Эхо удерживает плиту еще 5 секунд' },
  { id: 'jump', name: 'Квантовый скачок', text: '+10% к высоте прыжка' }
];
let dpr = 1, scale = 1, offsetX = 0, offsetY = 0, accumulator = 0, previousTimestamp = 0;
let cameraX=-546,cameraY=0,levelElapsed=0,cutsceneText='',cutsceneChars=0,cutsceneAge=0,transitionBusy=false,introTicks=0,introFromX=0,introFromY=0,runSeed=0,effectRandom=seededRandom(9137);
let gameMode='campaign',endlessBest=0;
const CUTSCENES={1:'Пробуждение. Путь наверх закрыт.',2:'Стена реактора не поддаётся обычному прыжку. Эхо может стать ступенью.',3:'Техотсек нестабилен. Следуй по ржавым платформам.',4:'[ХРОНОС]: Органика зафиксирована.',5:'Охранный контур активен. Лазеры следят за каждым движением.',6:'Периметр заблокирован. Используй временную петлю.',7:'Время распадается. Платформы долго не выдержат.',8:'Разломы растут. Найди устойчивую линию.',9:'Зона распада поглощает опоры.',10:'Ядро пробудилось. Синхронизируй две плиты.',11:'Два фантома удержат контур.',12:'Последний прыжок за грань.'};
function loadProgress(){try{const data=JSON.parse(localStorage.getItem('chronoEchoCampaign')||'{}');return {unlocked:Math.max(1,Math.min(12,Number(data.unlocked)||1)),stars:Array.from({length:12},(_,i)=>Math.max(0,Math.min(3,Number(data.stars?.[i])||0))),balance:Math.max(0,Number(data.balance)||0),rogueBest:Math.max(0,Number(data.rogueBest)||0)}}catch{return {unlocked:1,stars:Array(12).fill(0),balance:0,rogueBest:0}}}
let campaignSave = loadProgress();
let running=false,screenMode='title',level,sector=1,sectorSeed=0,recordBuffer=[],activeEchoes=[],echoSequence=0;
let particles = [], quarks = [], totalQuarks = 0, paradoxCount = 0, elapsedSeconds = 0, deathCount = 0, consecutiveDeaths = 0;
let perks = new Set(), loopSeconds = 25, maxEchoes = 2, maxSpeed = PHYSICS.maxVx, jumpForce = PHYSICS.jumpForce;
let jumpBufferTimer=0,coyoteTimer=0,screenShake=0,hitStopTicks=0,zoomTicks=0,shockwaveTicks=0,loopPenaltyTicks=0,teleportFlashTicks=0,pointerX=600,pointerY=350,teleportSource={x:0,y:0};
let gameTime = 0, ambientAudio = null, audioContext = null, stepTicks = 0, deathFragments = [];
let chronosQueue = [], typingTimer = null, cameraDust = Array.from({ length: 50 }, (_, i) => ({ x: (i * 239 + 67) % WORLD.width, y: (i * 127 + 31) % WORLD.height, size: i % 5 === 0 ? 2 : 1, drift: .12 + (i % 4) * .04 }));
const input={left:false,right:false,down:false,jump:false,jumpPressed:false,loop:false,reset:false,rewind:false,teleport:false};
const player={x:42,y:606,prevX:42,prevY:606,w:PLAYER.w,h:PLAYER.h,vx:0,vy:0,isGrounded:false,face:1,state:PlayerState.IDLE,animState:'idle'};
Object.defineProperty(player, 'hitbox', { get() { return { x: this.x, y: this.y, w: this.w, h: this.h }; } });

class Echo {
  constructor(frames) {
    this.id = ++echoSequence; this.frames = frames.map(frame => ({ ...frame })); this.index = 0;
    const first = this.frames[0]; Object.assign(this, { x: first.x, y: first.y, prevX: first.x, prevY: first.y, vx: first.vx, vy: first.vy, isGrounded: first.isGrounded, animState: first.animState, face: first.face || 1, state: 'PLAYING', sparkCooldown: 0 });
    Object.defineProperty(this, 'hitbox', { get() { return { x: this.x, y: this.y, w: PLAYER.w, h: PLAYER.h }; } });
  }
  update() {
    this.prevX = this.x; this.prevY = this.y;
    if (this.sparkCooldown > 0) this.sparkCooldown--;
    if (this.index < this.frames.length) {
      const frame = this.frames[this.index++];
      Object.assign(this, { x: frame.x, y: frame.y, vx: frame.vx, vy: frame.vy, isGrounded: frame.isGrounded, animState: frame.animState, face: frame.face || this.face });
    } else {
      const last = this.frames[this.frames.length - 1];
      Object.assign(this, { x: last.x, y: last.y, vx: last.vx, vy: last.vy, isGrounded: last.isGrounded, animState: 'idle', face: last.face || this.face, state: 'IDLE' });
    }
  }
}

function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect(); canvas.width = Math.round(rect.width * dpr); canvas.height = Math.round(rect.height * dpr);
  scale = Math.min(rect.width / WORLD.width, rect.height / WORLD.height);
  offsetX = (rect.width - WORLD.width * scale) / 2; offsetY = (rect.height - WORLD.height * scale) / 2;
}
window.addEventListener('resize', resize); resize();
function seededRandom(seed) {
  let value = seed >>> 0;
  return () => { value = (value + 0x6D2B79F5) | 0; let t = Math.imul(value ^ value >>> 15, 1 | value); t ^= t + Math.imul(t ^ t >>> 7, 61 | t); return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function generateSector(number) {
  sectorSeed=(gameMode==='rogue'?(runSeed^Math.imul(number,0x9e3779b9)):(number*918273+701))>>>0;
  const rand = seededRandom(sectorSeed), platforms = [{ x: 0, y: 650, w: WORLD.width, h: 50, kind: 'floor' }];
  if(number===1){return {number,name:'ПЛОСКАЯ КАМЕРА',spawnPoint:{x:42,y:606},platforms,plates:[{x:245,y:648,w:54,h:8,isPressed:false,pressAnim:0,id:0}],door:{x:1085,baseY:650,w:14,h:70,currentHeight:70},portal:{x:1120,y:585,w:48,h:60},lasers:[],quarkList:[{x:380,y:610,phase:.4,taken:false},{x:680,y:610,phase:1.7,taken:false},{x:930,y:610,phase:2.8,taken:false}],plateLatch:false,doorOpen:false}}
  if(number===2){const step=(x,y,w=100)=>({x,y,w,h:14,kind:'step',active:true,crumble:false,crumbleTimer:0,reformTimer:0,moving:false});platforms.push(step(105,560),step(235,490),step(365,420),step(390,350,95),{x:525,y:170,w:40,h:480,kind:'reactor-wall',active:true,crumble:false,crumbleTimer:0,reformTimer:0,moving:false},step(580,355),step(720,285),step(860,215),{x:1085,y:90,w:100,h:14,kind:'exit-step',active:true,crumble:false,crumbleTimer:0,reformTimer:0,moving:false});return {number,name:'ЭХО-ЛЕСТНИЦА',spawnPoint:{x:42,y:606},platforms,plates:[{x:155,y:648,w:52,h:8,isPressed:false,pressAnim:0,id:0}],door:{x:1085,baseY:165,w:14,h:95,currentHeight:95},portal:{x:1120,y:38,w:48,h:50},lasers:[{x:775,top:170,bottom:650,phase:rand()*Math.PI*2,pulsing:true,blockerId:null,endY:650}],quarkList:[{x:270,y:458,phase:.3,taken:false},{x:430,y:320,phase:1.5,taken:false},{x:635,y:323,phase:2.7,taken:false},{x:900,y:180,phase:4.1,taken:false}],plateLatch:false,doorOpen:false}}
  let pathY=560;
  for(let i=0;i<7;i++){
    if(gameMode==='rogue'&&i>0)pathY=Math.max(200,pathY-(48+Math.floor(rand()*19)));
    const stepY=gameMode==='rogue'?pathY:560-i*68;
    const block={x:100+i*142,y:stepY,w:126,h:14,kind:'step',index:i,active:true,crumble:number>=7&&number<=9&&(i===2||(number>=8&&i===5))};
    block.homeX = block.x; block.crumbleTimer = 0; block.reformTimer = 0;
    block.moving=number>=10&&i===4; block.movePhase = rand() * Math.PI * 2;
    platforms.push(block);
  }
  if(gameMode==='rogue'){const bridgeY=Math.max(130,pathY-80);platforms.push({x:1010,y:bridgeY,w:82,h:14,kind:'step',active:true,crumble:false,crumbleTimer:0,reformTimer:0,moving:false})}
  platforms.push({x:1085,y:90,w:100,h:14,kind:'exit-step',active:true,crumble:false,crumbleTimer:0,reformTimer:0,moving:false});
  const plateIndices=number>=10?[2,4]:[3];
  const plates = plateIndices.map((index, i) => ({ x: platforms[index + 1].x + 39, y: platforms[index + 1].y - 2, w: 48, h: 8, isPressed: false, pressAnim: 0, id: i }));
  const lasers=number>=3?[{x:660,top:105,bottom:650,phase:rand()*8,pulsing:number>=5,blockerId:null,endY:650}]:[];
  if(number>=4&&number<=6){lasers.push({x:430,top:185,bottom:650,phase:rand()*8,pulsing:true,blockerId:null,endY:650},{x:910,top:105,bottom:650,phase:rand()*8,pulsing:true,blockerId:null,endY:650})}
  if(number>=7)lasers.push({x:850,top:95,bottom:650,phase:rand()*8,pulsing:true,blockerId:null,endY:650});
  const quarkList = [];
  const pool = [1, 2, 4, 5]; for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; } const indices = pool.slice(0, 3 + (rand() > .5 ? 1 : 0));
  indices.forEach((index,i)=>{const p=platforms[index+1];quarkList.push({x:p.x+(i%2?92:28),y:p.y-34,phase:rand()*Math.PI*2,taken:false})});
  if(gameMode==='rogue'&&number>=3&&lasers.length&&rand()>.45){const riskPlatform=platforms[3+Math.floor(rand()*3)];quarkList.push({x:660,y:riskPlatform.y-30,phase:rand()*Math.PI*2,taken:false,risky:true})}
  return {
    number,name:number>=10?'СИНХРОННЫЙ УЗЕЛ':number>=7?'ЗОНА РАСПАДА':number>=4?'ОХРАННЫЙ ПЕРИМЕТР':'ТЕХОТСЕК',
    spawnPoint:{x:42,y:606},platforms,plates,door:{x:1085,baseY:165,w:14,h:95,currentHeight:95},portal:{x:1120,y:38,w:48,h:50},lasers,quarkList,requireTwoEchoes:number>=10,plateLatch:false,doorOpen:false
  };
}
level = generateSector(sector);
function audioReady() {
  try {
    audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audioContext.state === 'suspended') audioContext.resume();
    if (!ambientAudio) {
      const osc = audioContext.createOscillator(), lfo = audioContext.createOscillator(), lfoGain = audioContext.createGain(), gain = audioContext.createGain(), filter = audioContext.createBiquadFilter();
      osc.type = 'sine'; osc.frequency.value = 55; lfo.frequency.value = .12; lfoGain.gain.value = 4; lfo.connect(lfoGain); lfoGain.connect(osc.frequency);
      filter.type = 'lowpass'; filter.frequency.value = 130; gain.gain.value = .025; osc.connect(filter); filter.connect(gain); gain.connect(audioContext.destination); osc.start(); lfo.start(); ambientAudio = { osc, lfo, gain };
    }
  } catch {}
}
const generatedSfx={rewind:new Audio('sfx/rewind.wav'),teleport:new Audio('sfx/teleport.wav'),loop:new Audio('sfx/loop.wav')};generatedSfx.rewind.loop=true;generatedSfx.rewind.volume=.32;generatedSfx.teleport.volume=.55;generatedSfx.loop.volume=.52;
function playGeneratedSfx(name){const sound=generatedSfx[name];if(!sound)return;if(name!=='rewind')sound.currentTime=0;sound.play().catch(()=>{})}
function stopGeneratedSfx(name){const sound=generatedSfx[name];if(sound){sound.pause();sound.currentTime=0}}
function tone(startHz, endHz, duration, type = 'sine', volume = .07, delay = 0) {
  if (!audioContext) return;
  try {
    const now = audioContext.currentTime + delay, osc = audioContext.createOscillator(), gain = audioContext.createGain();
    osc.type = type; osc.frequency.setValueAtTime(Math.max(1, startHz), now); osc.frequency.exponentialRampToValueAtTime(Math.max(1, endHz), now + duration);
    gain.gain.setValueAtTime(volume, now); gain.gain.exponentialRampToValueAtTime(.001, now + duration); osc.connect(gain); gain.connect(audioContext.destination); osc.start(now); osc.stop(now + duration + .01);
  } catch {}
}
function sound(name) {
  audioReady(); if (!audioContext) return;
  if (name === 'jump') tone(200, 520, .17, 'sine', .075);
  if (name === 'land') tone(115, 58, .12, 'sine', .045);
  if (name === 'plate') { tone(720, 1180, .12, 'triangle', .07); tone(1450, 850, .19, 'sine', .03); }
  if (name === 'step') tone(100, 58, .05, 'triangle', .014);
  if (name === 'quark') [880, 1108, 1320, 1760].forEach((f, i) => tone(f, f * 1.01, .2, 'sine', .035, i * .055));
  if(name==='loop'||name==='rewind'||name==='teleport'){playGeneratedSfx(name);return}
  if (name === 'death') { tone(190, 55, .28, 'sawtooth', .065); tone(760, 150, .2, 'square', .018); }
  if (name === 'portal') [523, 659, 784, 1047].forEach((f, i) => tone(f, f * 1.02, .36, 'sine', .04, i * .09));
}
function chronos(message) {
  chronosQueue.push('[ХРОНОС]: «' + message + '»'); if (typingTimer) return;
  const next = () => {
    if (!chronosQueue.length) { typingTimer = null; return; }
    const text = chronosQueue.shift(); chronosLog.textContent = ''; let i = 0;
    const type = () => { chronosLog.textContent = text.slice(0, ++i); if (i < text.length) typingTimer = setTimeout(type, 13); else typingTimer = setTimeout(next, 2200); };
    type();
  }; next();
}
function updateHud() {
  const remaining=Math.max(0,loopSeconds-(recordBuffer.length+loopPenaltyTicks)/60);
  timerEl.textContent = remaining.toFixed(1); timerFill.style.transform = 'scaleX(' + remaining / loopSeconds + ')';
  timerWrap.classList.toggle('low', remaining < loopSeconds * .2);
  levelLabel.textContent=(gameMode==='rogue'?'СЕКТОР: '+sector+' / ∞':'СЕКТОР: '+sector+' / 12');quarkEl.textContent=totalQuarks;
  const laserBlocked = level?.lasers.some(laser => laser.blockerId !== null);
  statusEl.textContent = laserBlocked ? 'ЛУЧ ПЕРЕХВАЧЕН' : activeEchoes.length ? 'ЭХО АКТИВНО · ' + activeEchoes.length + '/' + maxEchoes : 'ЗАПИСЬ ЦИКЛА';
  echoSlotsEl.replaceChildren();
  for (let i = 0; i < maxEchoes; i++) { const slot = document.createElement('i'); slot.className = 'echo-slot' + (i < activeEchoes.length ? ' filled' : '') + (i === 1 && i < activeEchoes.length ? ' amber' : ''); echoSlotsEl.append(slot); }
}
function setSpawn() {
  player.x = level.spawnPoint.x; player.y = level.spawnPoint.y; player.prevX = player.x; player.prevY = player.y;
  player.vx=0;player.vy=0;player.isGrounded=false;player.face=1;player.state=PlayerState.IDLE;player.animState='idle';coyoteTimer=0;jumpBufferTimer=0;
}
function saveProgress(){try{localStorage.setItem('chronoEchoCampaign',JSON.stringify(campaignSave))}catch{}}
function transition(action){if(transitionBusy){action();return}transitionBusy=true;const shutters=$('#shutters');shutters.classList.add('closed');setTimeout(()=>{action();setTimeout(()=>{shutters.classList.remove('closed');setTimeout(()=>transitionBusy=false,260)},35)},260)}
function openCampaign(){running=false;gameMode='campaign';screenMode='campaign';exitMapButton.hidden=true;rogueButton.hidden=true;screen.classList.remove('hidden');perkChoices.classList.add('campaign-layout');screen.classList.remove('story-screen');screenTitle.hidden=false;$('.eyebrow').hidden=false;$('.key-guide').hidden=false;screenCopy.className='';screenTitle.innerHTML='КАРТА <b>СЕКТОРОВ</b>';screenCopy.textContent='◇ '+campaignSave.balance+' · СИНХРОКВАРКИ';startButton.hidden=true;perkChoices.replaceChildren();const grid=document.createElement('div');grid.className='level-grid';for(let i=1;i<=12;i++){const button=document.createElement('button');button.className='level-button';button.disabled=i>campaignSave.unlocked;button.innerHTML='СЕКТОР '+String(i).padStart(2,'0')+'<small>'+('★'.repeat(campaignSave.stars[i-1])+'☆'.repeat(3-campaignSave.stars[i-1]))+'</small>';button.setAttribute('aria-label','Сектор '+i+(button.disabled?' закрыт':', звёзд: '+campaignSave.stars[i-1]));button.addEventListener('click',()=>transition(()=>startSector(i)));grid.append(button)}perkChoices.append(grid);const actions=document.createElement('div');actions.className='map-actions';const back=document.createElement('button');back.textContent='В ГЛАВНОЕ МЕНЮ';back.onclick=()=>showTitle();actions.append(back);perkChoices.append(actions)}
function exitToCampaign(){running=false;hitStopTicks=0;activeEchoes=[];recordBuffer=[];input.left=false;input.right=false;input.down=false;input.jump=false;input.jumpPressed=false;input.loop=false;input.reset=false;input.rewind=false;input.teleport=false;stopGeneratedSfx('rewind');gameShell.classList.remove('rewinding');$('.crt-overlay').classList.remove('story-active');screen.classList.remove('story-screen');startButton.textContent='КАМПАНИЯ';openCampaign()}
function showTitle(){screenMode='title';running=false;exitMapButton.hidden=true;rogueButton.hidden=false;screen.classList.remove('hidden');screen.classList.remove('story-screen');perkChoices.classList.remove('campaign-layout');screenTitle.hidden=false;$('.eyebrow').hidden=false;$('.key-guide').hidden=false;screenCopy.className='';screenTitle.innerHTML='ХРОНО-<b>ЭХО</b>';screenCopy.innerHTML='Запиши свой путь. Оставь Эхо удерживать плиту.<br>Поднимись сквозь временной контур.';perkChoices.replaceChildren();startButton.textContent='КАМПАНИЯ';startButton.hidden=false}
function startSector(number){sector=number;loopSeconds=sector<=5?25:Math.max(15,25-(sector-5)*(10/7));loopPenaltyTicks=0;level=generateSector(sector);effectRandom=seededRandom(sectorSeed^0x51f15e);activeEchoes=[];recordBuffer=[];particles=[];levelElapsed=0;deathCount=0;consecutiveDeaths=0;hitStopTicks=0;setSpawn();screen.classList.add('hidden');$('#start-button').hidden=true;const narrative=gameMode==='campaign'?CUTSCENES[number]:null;if(narrative){startCutscene(narrative);return}startGameplay()}
function startCutscene(text){running=false;screenMode='cutscene';exitMapButton.hidden=true;rogueButton.hidden=true;screen.classList.remove('hidden');screen.classList.add('story-screen');screenTitle.hidden=true;$('.eyebrow').hidden=true;$('.key-guide').hidden=true;perkChoices.replaceChildren();screenCopy.className='story-text';screenCopy.textContent='';screenCopy.dataset.full=text;cutsceneText=text;cutsceneChars=0;cutsceneAge=0;startButton.textContent='ПРОПУСТИТЬ · ПРОБЕЛ';startButton.hidden=false;$('.crt-overlay').classList.add('story-active')}
function skipCutscene(){if(screenMode!=='cutscene')return;cutsceneChars=cutsceneText.length;screenCopy.textContent=cutsceneText;beginGameplayAfterStory()}
function beginGameplayAfterStory(){transition(()=>{screen.classList.add('hidden');$('.crt-overlay').classList.remove('story-active');screenTitle.hidden=false;$('.eyebrow').hidden=false;$('.key-guide').hidden=false;screenCopy.className='';startButton.textContent='КАМПАНИЯ';startButton.hidden=true;startGameplay()})}
function startGameplay(){running=true;screenMode='play';rogueButton.hidden=true;exitMapButton.hidden=false;screen.classList.remove('story-screen');perkChoices.classList.remove('campaign-layout');screen.classList.add('hidden');startButton.hidden=true;introTicks=150;introFromX=Math.max(-WORLD.width/2,Math.min(0,level.portal.x+level.portal.w/2-WORLD.width/2));introFromY=Math.max(-WORLD.height/2,Math.min(0,level.portal.y+level.portal.h/2-WORLD.height/2));cameraX=introFromX;cameraY=introFromY;hintEl.textContent='МАРШРУТ СЕКТОРА';chronos('Сектор '+sector+' развернут. Энтропия стабильна');updateHud()}
function beginRun(){audioReady();gameMode='campaign';loopPenaltyTicks=0;totalQuarks=campaignSave.balance;paradoxCount=0;elapsedSeconds=0;deathCount=0;consecutiveDeaths=0;perks=new Set();loopSeconds=25;maxEchoes=2;maxSpeed=PHYSICS.maxVx;jumpForce=PHYSICS.jumpForce;echoSequence=0;activeEchoes=[];recordBuffer=[];particles=[];winFlash.classList.remove('show');openCampaign()}
function startRogueRun(){audioReady();gameMode='rogue';loopPenaltyTicks=0;runSeed=((Date.now()^(performance.now()*1000))>>>0)||1;effectRandom=seededRandom(runSeed^0xa51c);sector=1;totalQuarks=campaignSave.balance;paradoxCount=0;elapsedSeconds=0;deathCount=0;consecutiveDeaths=0;perks=new Set();maxEchoes=2;maxSpeed=PHYSICS.maxVx;jumpForce=PHYSICS.jumpForce;loopSeconds=25;echoSequence=0;activeEchoes=[];recordBuffer=[];particles=[];level=generateSector(sector);effectRandom=seededRandom(sectorSeed^0x51f15e);levelElapsed=0;setSpawn();screen.classList.add('hidden');startGameplay()}
function resetSector() {
  if (!running) return;
  loopPenaltyTicks=0;
  const collectedQuarks = level.quarkList.map(quark => quark.taken);
  level=generateSector(sector);effectRandom=seededRandom(sectorSeed^0x51f15e);level.quarkList.forEach((quark,index)=> { quark.taken = collectedQuarks[index] || false; }); activeEchoes = []; recordBuffer = []; particles.length = 0; setSpawn(); screenShake = 5;
  hintEl.textContent = 'СЕКТОР СБРОШЕН. ВРЕМЕННАЯ ЛИНИЯ ОЧИЩЕНА.'; sound('loop'); updateHud();
}
function commitLoop() {
  if (!running || !recordBuffer.length) { input.loop = false; return; }
  const echo = new Echo(recordBuffer); activeEchoes.push(echo); if (activeEchoes.length > maxEchoes) activeEchoes.shift();
  recordBuffer=[];loopPenaltyTicks=0;setSpawn();paradoxCount++;shockwaveTicks=9;screenShake=Math.max(screenShake,5);document.querySelector('.game-shell').classList.add('loop-flash');setTimeout(()=>document.querySelector('.game-shell').classList.remove('loop-flash'),180);sound('loop');
  hintEl.textContent = echoSequence === 1 ? 'ЭХО ЗАПИСАНО. ИСПОЛЬЗУЙ ЕГО КАК ОПОРУ ИЛИ ГРУЗ.' : 'ВРЕМЕННАЯ ЛИНИЯ ЗАФИКСИРОВАНА'; updateHud();
}
function overlaps(a, b) { return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
function checkAABB(entity, plate) {
  const sensor = { x: plate.x, y: plate.y - 8, w: plate.w, h: 12 };
  return overlaps(entity.hitbox, sensor);
}
function burst(x, y, color, count = 12, speed = 3) {
  for(let i=0;i<count;i++){const angle=effectRandom()*Math.PI*2,velocity=speed*(.3+effectRandom()*.8),life=18+Math.floor(effectRandom()*26);particles.push({x,y,vx:Math.cos(angle)*velocity,vy:Math.sin(angle)*velocity-.4,life,maxLife:life,color,size:1+effectRandom()*2.2})}
}
function updateParticles() {
  for (let i = particles.length - 1; i >= 0; i--) { const p = particles[i]; p.life--; p.x += p.vx; p.y += p.vy; p.vy += .06; p.vx *= .97; if (p.life <= 0) particles.splice(i, 1); }
  if (screenShake > 0) screenShake *= .83; if (screenShake < .15) screenShake = 0;
  if(zoomTicks>0)zoomTicks--;if(shockwaveTicks>0)shockwaveTicks--;if(teleportFlashTicks>0)teleportFlashTicks--;
  for(const dust of cameraDust){dust.y+=dust.drift;if(dust.y>WORLD.height){dust.y=0;dust.x=effectRandom()*WORLD.width}}
}
function collisionBlocks() {
  const blocks = level.platforms.filter(block => block.active !== false && (!block.crumble || block.reformTimer === 0));
  blocks.push({x:-30,y:-500,w:30,h:1400},{x:WORLD.width,y:-500,w:30,h:1400},{x:-500,y:-500,w:2200,h:500},{x:0,y:0,w:WORLD.width,h:26,kind:'ceiling-wall'});
  const door = level.door;
  if (door.currentHeight > .1) blocks.push({ x: door.x, y: door.baseY - door.currentHeight, w: door.w, h: door.currentHeight, kind: 'door' });
  return blocks;
}
function resolveX() {
  const direction = Math.sign(player.vx); player.x += player.vx;
  for (const block of collisionBlocks()) {
    if (!overlaps(player.hitbox, block)) continue;
    if (direction > 0) player.x = block.x - player.w; else if (direction < 0) player.x = block.x + block.w;
    player.vx = 0;
  }
}
function resolveY(){
  const wasGrounded=player.isGrounded;player.isGrounded=false;player.vy=Math.min(PHYSICS.maxVy,player.vy+(player.vy>0&&input.down?PHYSICS.fastFallGravity:PHYSICS.gravity));const oldY=player.y,oldBottom=oldY+player.h;player.y+=player.vy;const blocks=collisionBlocks();let contact=null;
  if(player.vy>0){const bottom=player.y+player.h;for(const block of blocks){const horizontal=player.x+player.w>block.x&&player.x<block.x+block.w;const crossed=oldBottom<=block.y&&bottom>=block.y; if(horizontal&&crossed&&(!contact||block.y<contact.y))contact=block}if(contact){const impact=player.vy;player.y=contact.y-player.h;player.vy=0;player.isGrounded=true;coyoteTimer=7;if(!wasGrounded){burst(player.x+player.w/2,player.y+player.h,'#63efe8',5,1.4);if(impact>8){screenShake=Math.max(screenShake,2.5);sound('land')}}}}
  else if(player.vy<0){const oldTop=oldY,newTop=player.y;for(const block of blocks){const horizontal=player.x+player.w>block.x&&player.x<block.x+block.w;const crossed=oldTop>=block.y+block.h&&newTop<=block.y+block.h;if(horizontal&&crossed&&(!contact||block.y+block.h>contact.y+contact.h))contact=block}if(contact){player.y=contact.y+contact.h;player.vy=0}}
  if(player.vy>=0){let landing=null;for(const echo of activeEchoes){const horizontal=player.x+player.w>echo.x+2&&player.x<echo.x+PLAYER.w-2;const crossed=oldBottom<=echo.prevY+8&&player.y+player.h>=echo.y;if(horizontal&&crossed&&(!landing||echo.y<landing.y))landing=echo}if(landing&&(!contact||landing.y<=contact.y)){player.y=landing.y-player.h;player.vy=0;player.isGrounded=true;coyoteTimer=7;if(!wasGrounded){chronos('Эхо стабилизировано. Опорная поверхность активна.');burst(player.x+player.w/2,landing.y,'#b680ff',5,1.4)}}}
  if(player.isGrounded)coyoteTimer=7;else if(coyoteTimer>0)coyoteTimer--;
}
function updateJump() {
  if (input.jumpPressed) { jumpBufferTimer = 8; input.jumpPressed = false; }
  if (jumpBufferTimer > 0 && (player.isGrounded || coyoteTimer > 0)) {
    player.vy = jumpForce; player.isGrounded = false; coyoteTimer = 0; jumpBufferTimer = 0; sound('jump'); burst(player.x + player.w / 2, player.y + player.h, '#62fff0', 6, 1.1);
  } else if (jumpBufferTimer > 0) jumpBufferTimer--;
}
function updateMovement() {
  const axis = Number(input.right) - Number(input.left);
  if (axis) { player.vx = Math.max(-maxSpeed, Math.min(maxSpeed, player.vx + axis * PHYSICS.accX)); player.face = axis; }
  else { player.vx *= PHYSICS.frictionX; if (Math.abs(player.vx) < .1) player.vx = 0; }
  resolveX(); resolveY();
  if(player.state!==PlayerState.DEAD){player.state=!player.isGrounded?(player.vy<0?PlayerState.JUMP:PlayerState.FALL):Math.abs(player.vx)>.25?PlayerState.RUN:PlayerState.IDLE;player.animState=player.state===PlayerState.RUN?'run':player.state===PlayerState.IDLE?'idle':'air';}
  const targetCamX=Math.max(-WORLD.width/2,Math.min(0,player.x+player.w/2-WORLD.width/2));const targetCamY=Math.max(-WORLD.height/2,Math.min(0,player.y+player.h/2-WORLD.height/2));cameraX+=(targetCamX-cameraX)*.1;cameraY+=(targetCamY-cameraY)*.1;
  if (player.isGrounded && Math.abs(player.vx) > .45 && ++stepTicks >= 20) { stepTicks = 0; sound('step'); } else if (!player.isGrounded) stepTicks = 0;
  if (player.y > WORLD.height + 100) die();
}
function onPlatform(actor, platform) {
  return actor.x + actor.w > platform.x && actor.x < platform.x + platform.w && Math.abs(actor.y + actor.h - platform.y) < 4;
}
function updatePlatforms() {
  for (const platform of level.platforms) {
    if (platform.moving) { platform.x = platform.homeX + Math.sin(gameTime * 1.15 + platform.movePhase) * 21; }
    if (platform.reformTimer > 0) { platform.reformTimer--; if (platform.reformTimer === 0) { platform.active = true; platform.crumbleTimer = 0; burst(platform.x + platform.w / 2, platform.y, '#ffad54', 12, 2); } continue; }
    if (!platform.crumble || !platform.active) continue;
    const weighted = [player, ...activeEchoes].some(actor => onPlatform(actor, platform));
    if (weighted) { platform.crumbleTimer++; if (platform.crumbleTimer >= 48) { platform.active = false; platform.reformTimer = 240; burst(platform.x + platform.w / 2, platform.y, '#ff9e50', 18, 3); } }
    else platform.crumbleTimer = Math.max(0, platform.crumbleTimer - 1);
  }
}
function updatePlatesAndDoor() {
  const entitiesOnPlate = [player, ...activeEchoes];
  let changed = false;
  for (const plate of level.plates) {
    const echoOnPlate=activeEchoes.some(echo=>checkAABB(echo,plate));
    if(echoOnPlate&&perks.has('mass'))plate.echoHoldTimer=300;else if(plate.echoHoldTimer>0)plate.echoHoldTimer--;
    const pressed=level.requireTwoEchoes?echoOnPlate:(entitiesOnPlate.some(entity=>checkAABB(entity,plate))||(perks.has('mass')&&plate.echoHoldTimer>0));
    plate.pressAnim += ((pressed ? 1 : 0) - plate.pressAnim) * .22;
    if (pressed && !plate.isPressed) { sound('plate'); burst(plate.x + plate.w / 2, plate.y, '#5dfff0', 8, 1.8); }
    if (!pressed && plate.isPressed) changed = true;
    plate.isPressed = pressed;
  }
  const open=level.plates.every(plate=>plate.isPressed)&&(!level.requireTwoEchoes||(activeEchoes.length>=2&&level.plates.every(plate=>activeEchoes.some(echo=>checkAABB(echo,plate)))));
  level.doorOpen = open;
  const targetHeight = open ? 0 : level.door.h;
  level.door.currentHeight += (targetHeight - level.door.currentHeight) * .16;
  if (Math.abs(targetHeight - level.door.currentHeight) < .1) level.door.currentHeight = targetHeight;
  if (changed) hintEl.textContent = open ? 'СИСТЕМА РАЗБЛОКИРОВАНА. ПОРТАЛ АКТИВЕН.' : 'ПЛИТА ОТПУЩЕНА. УДЕРЖИ ВСЕ ПЛИТЫ ОДНОВРЕМЕННО.';
}
function updateLasers(){
  for(const laser of level.lasers){const active=!laser.pulsing||Math.sin(gameTime*2.2+laser.phase)>-.28;if(!active){laser.blockerId=null;laser.endY=laser.bottom;laser.active=false;continue}laser.active=true;let blocker=null;for(const echo of activeEchoes){if(echo.x<laser.x+2&&echo.x+PLAYER.w>laser.x-2&&echo.y+PLAYER.h>laser.top&&echo.y<laser.bottom&&(!blocker||echo.y<blocker.y))blocker=echo}laser.blockerId=blocker?blocker.id:null;laser.endY=blocker?Math.max(laser.top,blocker.y):laser.bottom;if(blocker&&blocker.sparkCooldown===0){burst(laser.x,laser.endY,'#b67aff',12,2.5);blocker.sparkCooldown=12}const activeSegment={x:laser.x-2,y:laser.top,w:4,h:Math.max(0,laser.endY-laser.top)};if(overlaps(player.hitbox,activeSegment)){die();return}}
}
function collectQuarks() {
  for (const quark of level.quarkList) {
    if (quark.taken) continue;
    const box = { x: quark.x - 10, y: quark.y - 10, w: 20, h: 20 };
    if (overlaps(player.hitbox, box)) {
      quark.taken=true;totalQuarks++;campaignSave.balance=totalQuarks;saveProgress();zoomTicks=3;burst(quark.x,quark.y,'#ffe47a',18,3);sound('quark');updateHud();
      if (level.quarkList.every(item => item.taken)) chronos('Жадность перегружает темпоральный контур реактора');
    }
  }
}
function updatePortal() {
  if (level.door.currentHeight > 1 || !overlaps(player.hitbox, level.portal)) return;
  finishSector();
}
function updateEchoes() { for (const echo of activeEchoes) echo.update(); }
function recordFrame(){const maxTicks=loopSeconds*60;if(recordBuffer.length+loopPenaltyTicks<maxTicks)recordBuffer.push({x:player.x,y:player.y,vx:player.vx,vy:player.vy,isGrounded:player.isGrounded,animState:player.animState,state:player.state,face:player.face,coyoteTimer,jumpBufferTimer,loopPenaltyTicks})}
function updateDeathFragments() {
  for (const part of deathFragments) { part.x += part.vx; part.y += part.vy; part.life--; part.vy += .07; }
  deathFragments = deathFragments.filter(part => part.life > 0);
}
function die(){
  if(!running||hitStopTicks>0)return;
  deathCount++;consecutiveDeaths++;player.state=PlayerState.DEAD;hitStopTicks=4;screenShake=11;sound('death');
  for(let i=0;i<24;i++)deathFragments.push({x:player.x+player.w/2,y:player.y+player.h/2,vx:(effectRandom()-.5)*8,vy:(effectRandom()-.5)*8,life:34,color:'#55f5e9'});
  if (consecutiveDeaths === 2) chronos('Зафиксирована деградация алгоритма. Рекомендую сменить паттерн движения');
  hintEl.textContent='КАЙ РАССЕЯН. ТОЧКА ВОЗВРАТА ВОССТАНОВЛЕНА.';
}
function rewindOneFrame(){if(!recordBuffer.length)return false;recordBuffer.pop();const frame=recordBuffer[recordBuffer.length-1];if(frame){player.prevX=player.x;player.prevY=player.y;player.x=frame.x;player.y=frame.y;player.vx=frame.vx;player.vy=frame.vy;player.isGrounded=frame.isGrounded;player.animState=frame.animState||'idle';player.state=frame.state||PlayerState.IDLE;player.face=frame.face||1;coyoteTimer=frame.coyoteTimer||0;jumpBufferTimer=frame.jumpBufferTimer||0;loopPenaltyTicks=frame.loopPenaltyTicks||0}else{setSpawn();loopPenaltyTicks=0}const targetX=Math.max(-WORLD.width/2,Math.min(0,player.x+player.w/2-WORLD.width/2)),targetY=Math.max(-WORLD.height/2,Math.min(0,player.y+player.h/2-WORLD.height/2));cameraX+=(targetX-cameraX)*.1;cameraY+=(targetY-cameraY)*.1;return true}
function teleportToEcho(){input.teleport=false;const echo=activeEchoes.find(item=>item.state==='IDLE'||item.state==='PLAYING');if(!echo){hintEl.textContent='НЕТ АКТИВНОГО ЭХО ДЛЯ ТЕЛЕПОРТА';return}teleportSource={x:player.x+player.w/2,y:player.y+player.h/2};const fromX=teleportSource.x,fromY=teleportSource.y;player.prevX=echo.x;player.prevY=echo.y-player.h;player.x=echo.x;player.y=echo.y-player.h;player.vx=0;player.vy=0;player.isGrounded=true;player.state=PlayerState.IDLE;player.animState='idle';coyoteTimer=7;loopPenaltyTicks+=180;teleportFlashTicks=10;screenShake=Math.max(screenShake,3);burst(fromX,fromY,'#55f7ff',12,2.4);burst(player.x+player.w/2,player.y+player.h,'#c387ff',14,2.8);sound('teleport');hintEl.textContent='ТЕЛЕПОРТ: −3.0 СЕКУНДЫ';updateHud()}
function skipCampaignSector(){if(gameMode!=='campaign'||totalQuarks<25||sector>=12)return;totalQuarks-=25;campaignSave.balance=totalQuarks;campaignSave.stars[sector-1]=0;campaignSave.unlocked=Math.max(campaignSave.unlocked,Math.min(12,sector+1));saveProgress();activeEchoes=[];recordBuffer=[];openCampaign()}
function portalHackButton(){const button=document.createElement('button');button.textContent='ВЗЛОМ ПОРТАЛА (Цена: 25 Кварков)';button.disabled=gameMode!=='campaign'||totalQuarks<25||sector>=12;button.addEventListener('click',skipCampaignSector);return button}
function resumePause(){if(screenMode!=='pause')return;screenMode='play';running=true;screen.classList.add('hidden');exitMapButton.hidden=false}
function openPause(){if(!running)return;running=false;screenMode='pause';input.left=false;input.right=false;input.down=false;input.jump=false;input.jumpPressed=false;input.loop=false;input.reset=false;input.rewind=false;input.teleport=false;stopGeneratedSfx('rewind');gameShell.classList.remove('rewinding');exitMapButton.hidden=true;screen.classList.remove('hidden');screenTitle.hidden=false;$('.eyebrow').hidden=false;screenTitle.innerHTML='ПАУЗА';screenCopy.className='';screenCopy.textContent='СЕКТОР '+String(sector).padStart(2,'0')+' · '+totalQuarks+' ◇';startButton.hidden=true;rogueButton.hidden=true;perkChoices.replaceChildren();perkChoices.classList.add('campaign-layout');const actions=document.createElement('div');actions.className='map-actions';const resume=document.createElement('button');resume.textContent='ПРОДОЛЖИТЬ';resume.onclick=resumePause;actions.append(resume);if(gameMode==='campaign')actions.append(portalHackButton());const map=document.createElement('button');map.textContent='К КАРТЕ СЕКТОРОВ';map.onclick=exitToCampaign;actions.append(map);perkChoices.append(actions)}
function finishSector(){sound('portal');running=false;if(gameMode==='rogue'){const cleared=sector;sector++;loopPenaltyTicks=0;loopSeconds=sector<=5?25:Math.max(15,25-(sector-5)*(10/7));level=generateSector(sector);effectRandom=seededRandom(sectorSeed^0x51f15e);activeEchoes=[];recordBuffer=[];particles.length=0;levelElapsed=0;deathCount=0;setSpawn();campaignSave.balance=totalQuarks;campaignSave.rogueBest=Math.max(campaignSave.rogueBest,cleared);saveProgress();if(cleared%3===0){openShop();return}startGameplay();return}levelElapsed=Math.max(levelElapsed,FIXED_DT);const all=level.quarkList.every(q=>q.taken);const stars=1+(all?1:0)+(deathCount===0&&levelElapsed<=20?1:0);campaignSave.stars[sector-1]=Math.max(campaignSave.stars[sector-1],stars);campaignSave.unlocked=Math.max(campaignSave.unlocked,Math.min(12,sector+1));campaignSave.balance=totalQuarks;saveProgress();showVictory(stars,all,deathCount===0&&levelElapsed<=20)}
function showVictory(stars,allQuarks,speedrun){screenMode='victory';running=false;rogueButton.hidden=true;exitMapButton.hidden=true;screen.classList.remove('hidden');screen.classList.remove('story-screen');screenTitle.hidden=false;$('.eyebrow').hidden=false;screenCopy.className='';startButton.hidden=true;perkChoices.classList.add('campaign-layout');screenTitle.innerHTML=sector===12?'СИНГУЛЯРНОСТЬ <b>ПРЕОДОЛЕНА</b>':'СЕКТОР <b>ПРОЙДЕН</b>';screenCopy.textContent='СЕКТОР '+String(sector).padStart(2,'0')+' · '+formatTime(levelElapsed)+' · '+totalQuarks+' ◇';perkChoices.replaceChildren();const row=document.createElement('div');row.className='star-row';for(let i=1;i<=3;i++){const star=document.createElement('span');star.textContent='★';if(i<=stars){star.className='earned';star.style.animationDelay=(i*.35)+'s'}row.append(star)}perkChoices.append(row);const result=document.createElement('div');result.className='campaign-result';result.textContent=(allQuarks?'ВСЕ КВАРКИ СОБРАНЫ':'НЕ ВСЕ КВАРКИ')+' · '+(speedrun?'БЕЗ СМЕРТЕЙ · ДО 20 СЕК':'СПИДРАН НЕ ЗАСЧИТАН');perkChoices.append(result);const actions=document.createElement('div');actions.className='map-actions';const next=document.createElement('button');next.textContent=sector<12?'СЛЕДУЮЩИЙ СЕКТОР':'К КАМПАНИИ';next.onclick=()=>transition(()=>sector<12?startSector(sector+1):openCampaign());const map=document.createElement('button');map.textContent='К КАРТЕ СЕКТОРОВ';map.onclick=()=>transition(openCampaign);actions.append(next,map);perkChoices.append(actions)}
function showDefeat(){running=false;screenMode='defeat';if(gameMode==='rogue'){campaignSave.rogueBest=Math.max(campaignSave.rogueBest,Math.max(0,sector-1));campaignSave.balance=totalQuarks;saveProgress()}rogueButton.hidden=true;input.left=false;input.right=false;input.down=false;input.jump=false;input.jumpPressed=false;input.loop=false;input.reset=false;input.rewind=false;input.teleport=false;stopGeneratedSfx('rewind');gameShell.classList.remove('rewinding');exitMapButton.hidden=true;screen.classList.remove('hidden','story-screen');screenTitle.hidden=false;$('.eyebrow').hidden=false;screenCopy.className='';screenTitle.innerHTML='ЦИКЛ <b>ПРЕРВАН</b>';screenCopy.textContent=gameMode==='rogue'?'СИНГУЛЯРНОСТЬ ПОГЛОТИЛА КАЯ · РЕКОРД: '+campaignSave.rogueBest+' СЕКТОРОВ':'КАЙ ПОТЕРЯН · ПОПЫТКИ ИСЧЕРПАНЫ';perkChoices.replaceChildren();perkChoices.classList.add('campaign-layout');startButton.hidden=true;const actions=document.createElement('div');actions.className='map-actions';if(gameMode==='campaign'){const retry=document.createElement('button');retry.textContent='ПОВТОРИТЬ СЕКТОР';retry.onclick=()=>transition(()=>startSector(sector));actions.append(retry,portalHackButton())}const map=document.createElement('button');map.textContent='К КАРТЕ СЕКТОРОВ';map.onclick=()=>transition(openCampaign);actions.append(map);perkChoices.append(actions)}
function openShop(){
  running=false;screenMode='shop';exitMapButton.hidden=true;rogueButton.hidden=true;screen.classList.remove('hidden');
  screenTitle.innerHTML = 'ТЕРМИНАЛ <b>АПГРЕЙДОВ</b>'; screenCopy.textContent = 'Выбери одну модификацию. Стоимость: 3 хроно-кварка.';
  startButton.hidden = true; perkChoices.replaceChildren();
  const shopRandom=seededRandom((runSeed^Math.imul(sector,0x45d9f3b))>>>0),shopPool=[...PERKS];for(let i=shopPool.length-1;i>0;i--){const j=Math.floor(shopRandom()*(i+1));[shopPool[i],shopPool[j]]=[shopPool[j],shopPool[i]]}const choices=shopPool.slice(0,3);
  for (const perk of choices) {
    const button = document.createElement('button'); button.className = 'perk-card'; button.innerHTML = '<strong>' + perk.name + '</strong><small>' + perk.text + '</small><em>◇ 3 КВАРКА</em>';
    button.disabled = totalQuarks < 3; if (button.disabled) button.title = 'Недостаточно хроно-кварков';
    button.addEventListener('click',()=>{if(totalQuarks<3)return;totalQuarks-=3;campaignSave.balance=totalQuarks;applyPerk(perk);saveProgress();perkChoices.replaceChildren();chronos('Вмешательство в системный реестр зафиксировано. Модификация принята');startGameplay()});
    perkChoices.append(button);
  }
  if (totalQuarks < 3) screenCopy.textContent = 'Недостаточно кварков для покупки. Продолжи путь.';
  const continueButton = document.createElement('button'); continueButton.className = 'perk-card'; continueButton.innerHTML = '<strong>Продолжить</strong><small>Оставить систему без изменений</small><em>БЕСПЛАТНО</em>';
  continueButton.addEventListener('click',()=>{perkChoices.replaceChildren();startGameplay()}); perkChoices.append(continueButton);
}
function applyPerk(perk) {
  perks.add(perk.id);
  if (perk.id === 'time') loopSeconds += 3;
  if (perk.id === 'drift') maxSpeed *= 1.15;
  if (perk.id === 'echo') maxEchoes = 3;
  if (perk.id === 'jump') jumpForce *= 1.1;
}
function finishRun() {
  running = false; screenMode = 'over'; screen.classList.remove('hidden'); screenTitle.innerHTML = 'ЦИКЛ <b>ЗАВЕРШЕН</b>';
  screenCopy.innerHTML = 'Пройдено секторов: ' + (sector - 1) + '<br>Время: ' + formatTime(elapsedSeconds) + ' · Временных парадоксов: ' + paradoxCount;
  perkChoices.replaceChildren(); startButton.hidden = false; startButton.textContent = 'НОВЫЙ ЦИКЛ';
}
function formatTime(seconds) { const mins = Math.floor(seconds / 60), secs = Math.floor(seconds % 60); return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0'); }
function physicsTick(){
  updateParticles();updateDeathFragments();gameTime+=FIXED_DT;
  if(screenMode==='cutscene'){cutsceneAge+=FIXED_DT;const count=Math.min(cutsceneText.length,Math.floor(cutsceneAge*34));if(count>cutsceneChars){if(count%3===0){audioReady();tone(680,540,.025,'square',.008)}cutsceneChars=count;screenCopy.textContent=cutsceneText.slice(0,count)}return}
  if(!running)return;
  if(introTicks>0){introTicks--;const t=1-introTicks/150,e=t*t*(3-2*t);const targetX=Math.max(-WORLD.width/2,Math.min(0,player.x+player.w/2-WORLD.width/2)),targetY=Math.max(-WORLD.height/2,Math.min(0,player.y+player.h/2-WORLD.height/2));cameraX=introFromX+(targetX-introFromX)*e;cameraY=introFromY+(targetY-introFromY)*e;input.left=false;input.right=false;input.down=false;input.jump=false;input.jumpPressed=false;input.loop=false;input.reset=false;input.rewind=false;input.teleport=false;stopGeneratedSfx('rewind');gameShell.classList.remove('rewinding');return}
  elapsedSeconds+=FIXED_DT;levelElapsed+=FIXED_DT;
  if(hitStopTicks>0){hitStopTicks--;if(!hitStopTicks){burst(player.x+PLAYER.w/2,player.y+PLAYER.h/2,'#55f5e9',15,3);if(gameMode==='rogue'||deathCount>=MAX_DEATHS)showDefeat();else setSpawn()}return}
  if (input.reset) { input.reset = false; resetSector(); return; }
  if(input.loop){input.loop=false;commitLoop()}
  if(input.rewind){rewindOneFrame();updateHud();return}
  if(input.teleport){teleportToEcho();return}
  updateEchoes(); updatePlatforms(); player.prevX = player.x; player.prevY = player.y;
  updateJump(); updateMovement(); if (!running) return;
  recordFrame();updatePlatesAndDoor();updateLasers();if(!running||hitStopTicks>0)return;
  collectQuarks(); updatePortal(); if (!running) return;
  if(recordBuffer.length+loopPenaltyTicks>=loopSeconds*60)commitLoop();updateHud();
}

function getBiome(){return BIOMES[Math.min(3,Math.floor((Math.max(1,sector)-1)/3))]}
function neonLine(x1, y1, x2, y2, color, width = 1, blur = 12) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.shadowColor = color; ctx.shadowBlur = blur; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); ctx.restore();
}
function drawBackground() {
  const biome=getBiome(),pulse=(Math.sin(gameTime*1.4)+1)/2;const palettes={tech:['#080d1b','#101b2a','#17202a'],guard:['#180b16','#32121d','#24191f'],toxic:['#07150f','#122418','#171f17'],core:['#16070d','#321018','#211018']};const colors=palettes[biome.key];const gradient=ctx.createLinearGradient(0,0,0,WORLD.height);gradient.addColorStop(0,colors[0]);gradient.addColorStop(.62,biome.key==='core'&&pulse>.6?'#42101a':colors[1]);gradient.addColorStop(1,colors[2]);ctx.fillStyle=gradient;ctx.fillRect(0,0,WORLD.width,WORLD.height);
  const drift=(gameTime*8)%48, parallaxX=(((-cameraX*.08)%48)+48)%48, parallaxY=(((-cameraY*.08)%48)+48)%48;ctx.save();ctx.strokeStyle='#28425735';ctx.lineWidth=1;
  for(let x=-48+parallaxX;x<=WORLD.width+48;x+=48){ctx.beginPath();ctx.moveTo(x,45);ctx.lineTo(x,WORLD.height);ctx.stroke()}
  for(let y=55-drift+parallaxY;y<WORLD.height;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(WORLD.width,y);ctx.stroke()}
  ctx.strokeStyle='#8a68ba12';for(let x=-96+parallaxX*.42;x<WORLD.width+96;x+=96){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,WORLD.height);ctx.stroke()}ctx.restore();
  if(biome.key==='toxic'){ctx.save();ctx.strokeStyle='#8cff4c18';ctx.lineWidth=2;for(let i=0;i<6;i++){const x=((i*211-cameraX*.18+gameTime*3)%(WORLD.width+180))-90;ctx.beginPath();ctx.moveTo(x,90);ctx.lineTo(x-48,340);ctx.lineTo(x+18,510);ctx.stroke()}ctx.restore()}
  for (const dust of cameraDust) { ctx.globalAlpha = .3 + Math.sin(gameTime + dust.x) * .16; ctx.fillStyle = '#8acbd0'; ctx.fillRect(dust.x, dust.y, dust.size, dust.size); } ctx.globalAlpha = 1;
  const glow=ctx.createRadialGradient(660,360,10,660,360,360),glowColors={tech:'#cb704418',guard:'#c421451e',toxic:'#74ff3820',core:'#ff173a28'};glow.addColorStop(0,glowColors[biome.key]);glow.addColorStop(1,'#5027a000');ctx.fillStyle=glow;ctx.fillRect(250,80,800,580);
  ctx.fillStyle = '#91a6c44c'; ctx.font = '11px "Chakra Petch",sans-serif'; ctx.letterSpacing = '2px'; ctx.fillText('СЕКТОР ' + String(sector).padStart(2, '0') + ' / ' + level.name, 38, 113);
}
function drawReactorWalls(){const walls=[{x:-28,y:0,w:28,h:650},{x:WORLD.width,y:0,w:28,h:650},{x:0,y:0,w:WORLD.width,h:26}];for(const wall of walls){ctx.save();ctx.fillStyle='#252a32';ctx.fillRect(wall.x,wall.y,wall.w,wall.h);ctx.beginPath();ctx.rect(wall.x,wall.y,wall.w,wall.h);ctx.clip();ctx.strokeStyle='#89909b22';ctx.lineWidth=1;for(let x=Math.floor(wall.x/14)*14;x<wall.x+wall.w;x+=14){ctx.beginPath();ctx.moveTo(x,wall.y);ctx.lineTo(x,wall.y+wall.h);ctx.stroke()}for(let y=Math.floor(wall.y/14)*14;y<wall.y+wall.h;y+=14){ctx.beginPath();ctx.moveTo(wall.x,y);ctx.lineTo(wall.x+wall.w,y);ctx.stroke()}ctx.restore();neonLine(wall.x,wall.y,wall.x+wall.w,wall.y,'#8e98a744',1,7)}}
function drawPlatforms() {
  for (const block of level.platforms) {
    if (block.active === false && !block.reformTimer) continue;
    if(block.kind==='reactor-wall'){ctx.save();ctx.fillStyle='#343941';ctx.shadowColor='#59616d';ctx.shadowBlur=16;ctx.fillRect(block.x,block.y,block.w,block.h);ctx.beginPath();ctx.rect(block.x,block.y,block.w,block.h);ctx.clip();ctx.strokeStyle='#aab3bf25';ctx.lineWidth=1;for(let x=block.x+12;x<block.x+block.w;x+=12){ctx.beginPath();ctx.moveTo(x,block.y);ctx.lineTo(x,block.y+block.h);ctx.stroke()}for(let y=block.y+12;y<block.y+block.h;y+=12){ctx.beginPath();ctx.moveTo(block.x,y);ctx.lineTo(block.x+block.w,y);ctx.stroke()}ctx.restore();neonLine(block.x,block.y,block.x+block.w,block.y,'#b0b6c277',2,12);continue}
    if (block.reformTimer > 0) { ctx.globalAlpha = .2 + Math.sin(gameTime * 12) * .1; ctx.strokeStyle = '#ffaf55'; ctx.strokeRect(block.x, block.y, block.w, block.h); ctx.globalAlpha = 1; continue; }
    const crumble=block.crumble,biome=getBiome();const accents={tech:'#cb7044',guard:'#b7bec8',toxic:'#93ef58',core:'#ff5362'};const color=crumble?'#ffad54':block.kind==='floor'?'#525963':accents[biome.key];
    ctx.save(); ctx.fillStyle=block.kind==='floor'?'#101a2a':crumble?'#271c20':biome.key==='tech'?'#27221f':biome.key==='guard'?'#252a34':biome.key==='toxic'?'#18271c':'#2a151b'; ctx.shadowColor = color; ctx.shadowBlur = block.kind === 'floor' ? 0 : 12; ctx.fillRect(block.x, block.y, block.w, block.h); ctx.restore();
    neonLine(block.x, block.y, block.x + block.w, block.y, color, block.kind === 'floor' ? 1 : 2);
    if (crumble) { ctx.save(); ctx.beginPath(); ctx.rect(block.x, block.y, block.w, block.h); ctx.clip(); ctx.strokeStyle = '#ffb15099'; ctx.lineWidth = 5; for (let x = block.x - 10; x < block.x + block.w + 12; x += 16) { ctx.beginPath(); ctx.moveTo(x, block.y + block.h); ctx.lineTo(x + 12, block.y); ctx.stroke(); } ctx.restore(); if (block.crumbleTimer) { ctx.fillStyle = '#ffcf82'; ctx.fillRect(block.x, block.y - 5, block.w * block.crumbleTimer / 48, 2); } }
    if (block.moving) { ctx.fillStyle = '#8db6ce'; ctx.font = '9px monospace'; ctx.fillText('⇆', block.x + block.w / 2 - 4, block.y - 5); }
  }
  ctx.save(); ctx.strokeStyle = '#56f5e9'; ctx.shadowColor = '#56f5e9'; ctx.shadowBlur = 13; ctx.beginPath(); ctx.arc(54, 633, 11, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  ctx.fillStyle = '#8ba6ad'; ctx.font = '9px "Chakra Petch",sans-serif'; ctx.fillText('СТАРТ', 37, 615);
}
function drawPlatesAndWire() {
  for (const plate of level.plates) {
    const door = level.door, cx = plate.x + plate.w / 2, cy = plate.y;
    ctx.save(); ctx.strokeStyle = '#56f5e9'; ctx.globalAlpha = plate.isPressed ? .65 : .28; ctx.lineWidth = 2; ctx.shadowColor = '#59f7ec'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.bezierCurveTo(cx + 90, cy + 40, 940, 230, door.x - 8, door.baseY - 35); ctx.stroke(); ctx.restore();
    const pulse = (gameTime * 1.25 + plate.id * .3) % 1; neonLine(cx, cy, cx + (door.x - cx) * pulse, cy + (door.baseY - 35 - cy) * pulse, '#a1fff4', 2, 8);
    const height = plate.h - plate.pressAnim * 4; ctx.save(); ctx.fillStyle = plate.isPressed ? '#8ffff0' : '#7052a1'; ctx.shadowColor = plate.isPressed ? '#59ffdd' : '#aa72ff'; ctx.shadowBlur = 13; ctx.fillRect(plate.x, plate.y - height, plate.w, height); ctx.restore();
    ctx.fillStyle = '#aabbd0'; ctx.font = '8px "Chakra Petch",sans-serif'; ctx.textAlign = 'center'; ctx.fillText('ПЛИТА ' + (plate.id + 1), cx, plate.y - 13); ctx.textAlign = 'left';
  }
}
function drawDoorPortal() {
  const door = level.door;
  if (door.currentHeight > .5) { const y = door.baseY - door.currentHeight; ctx.save(); ctx.fillStyle = '#271625'; ctx.shadowColor = '#ff477d'; ctx.shadowBlur = 16; ctx.fillRect(door.x, y, door.w, door.currentHeight); ctx.restore(); neonLine(door.x, y, door.x, door.baseY, '#ff477d', 3); neonLine(door.x + door.w, y, door.x + door.w, door.baseY, '#ff477d', 3); }
  else { neonLine(door.x, door.baseY, door.x, door.baseY - door.h, '#62f4e6', 2); neonLine(door.x + door.w, door.baseY, door.x + door.w, door.baseY - door.h, '#62f4e6', 2); }
  const p = level.portal; ctx.save(); ctx.strokeStyle = level.doorOpen ? '#a0fff4' : '#ff547a'; ctx.shadowColor = ctx.strokeStyle; ctx.shadowBlur = 22; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(p.x + p.w / 2, p.y + p.h / 2, 16 + Math.sin(gameTime * 3) * 2, 23, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
  ctx.fillStyle = level.doorOpen ? '#8cfcf0' : '#ff7a97'; ctx.font = '9px "Chakra Petch",sans-serif'; ctx.fillText(level.doorOpen ? 'ВЫХОД' : 'ЗАПЕРТО', p.x - 2, p.y + p.h + 15);
}
function drawLasers() {
  for (const laser of level.lasers) {
    const active = !laser.pulsing || Math.sin(gameTime * 2.2 + laser.phase) > -.28;
    for (let y = laser.top + 8; y < laser.bottom; y += 20) { ctx.fillStyle = '#ffcb55'; ctx.save(); ctx.translate(laser.x - 22, y); ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(7, 12); ctx.lineTo(-7, 12); ctx.closePath(); ctx.fill(); ctx.restore(); }
    if(active){const end=laser.blockerId!==null?laser.endY:laser.bottom;neonLine(laser.x,laser.top,laser.x,end,'#ff174f55',10,34);neonLine(laser.x,laser.top,laser.x,end,'#ff315f',3,24);neonLine(laser.x-1,laser.top,laser.x-1,end,'#ffd5dfaa',1,8);if(laser.blockerId!==null){neonLine(laser.x-7,end,laser.x+7,end,'#ffbd69',2,15);ctx.save();ctx.fillStyle='#f8b8ff';ctx.shadowColor='#db87ff';ctx.shadowBlur=14;ctx.beginPath();ctx.arc(laser.x,end,3+Math.sin(gameTime*28)*1.4,0,Math.PI*2);ctx.fill();ctx.restore()}}
    ctx.fillStyle = '#ffb44f'; ctx.font = '9px "Chakra Petch",sans-serif'; ctx.textAlign = 'center'; ctx.fillText(laser.blockerId !== null ? 'ЛУЧ РАССЕЯН ЭХО' : laser.pulsing ? 'ИМПУЛЬСНЫЙ ЛАЗЕР' : 'ОПАСНО · ЛАЗЕР', laser.x, laser.top - 8); ctx.textAlign = 'left';
  }
}
function drawQuarks() {
  for (const q of level.quarkList) { if (q.taken) continue; const angle = gameTime * 2.2 + q.phase; ctx.save(); ctx.translate(q.x, q.y + Math.sin(angle) * 4); ctx.rotate(angle); ctx.fillStyle = '#ffe47a'; ctx.shadowColor = '#ffd34e'; ctx.shadowBlur = 17; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(7, 0); ctx.lineTo(0, 9); ctx.lineTo(-7, 0); ctx.closePath(); ctx.fill(); ctx.restore(); }
}
function drawCharacter(actor, alpha, echoIndex = -1) {
  const x = actor.prevX + (actor.x - actor.prevX) * alpha, y = actor.prevY + (actor.y - actor.prevY) * alpha;
  const colors = echoIndex < 0 ? { main: '#55f6e9', body: '#38c9c6', alpha: 1 } : echoIndex === 0 ? { main: '#bd81ff', body: '#8b55c8', alpha: .53 } : echoIndex === 1 ? { main: '#ffc46a', body: '#dc8739', alpha: .5 } : { main: '#7ae4ff', body: '#408db0', alpha: .48 };
  ctx.save(); ctx.globalAlpha = colors.alpha; ctx.translate(x + PLAYER.w / 2, y); ctx.scale(actor.face || 1, 1);
  if (echoIndex >= 0) { ctx.strokeStyle = colors.main + '66'; ctx.lineWidth = 1; ctx.shadowColor = colors.main; ctx.shadowBlur = 14; for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(-10 - i * 5, 10 + i * 10); ctx.lineTo(-17 - i * 5, 12 + i * 10); ctx.stroke(); } if(Math.sin(gameTime*19+(actor.id||echoIndex)*7)>.97){ctx.fillStyle=colors.main+'88';ctx.fillRect(-12,(Math.sin(gameTime*43+echoIndex*11)*.5+.5)*PLAYER.h-5,30,2)} }
  ctx.shadowColor = colors.main; ctx.shadowBlur = 16; ctx.fillStyle = colors.body; ctx.beginPath(); ctx.roundRect(-8, 2, 16, 14, 5); ctx.fill(); ctx.fillStyle = '#07131d'; ctx.fillRect(1, 7, 5, 3);
  ctx.fillStyle = colors.main; ctx.beginPath(); ctx.roundRect(-9, 17, 18, 16, 4); ctx.fill(); const run = actor.animState === 'run' ? Math.sin(gameTime * 16) * 2 : 0;
  ctx.fillRect(-8, 32, 6, 10 + run); ctx.fillRect(3, 32, 6, 10 - run); ctx.fillRect(-13, 19, 4, 12); ctx.fillRect(9, 19, 4, 12); ctx.fillStyle = '#eaffff'; ctx.fillRect(-6, 5, 3, 2); ctx.restore();
  if (echoIndex < 0) { ctx.save(); ctx.strokeStyle = '#75fff34a'; ctx.beginPath(); ctx.ellipse(x + PLAYER.w / 2, y + PLAYER.h + 2, 18, 4, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
}
function drawParticles() {
  for (const p of particles) { ctx.save(); ctx.globalAlpha = Math.max(0, p.life / p.maxLife); ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 9; ctx.fillRect(p.x, p.y, p.size, p.size); ctx.restore(); }
  for (const p of deathFragments) { ctx.save(); ctx.globalAlpha = p.life / 34; ctx.fillStyle = p.color; ctx.shadowColor = p.color; ctx.shadowBlur = 9; ctx.fillRect(p.x, p.y, 3, 3); ctx.restore(); }
}
function drawGear(cx,cy,r,angle,color){ctx.save();ctx.translate(cx,cy);ctx.rotate(angle);ctx.fillStyle=color;ctx.strokeStyle='#a4adb766';ctx.lineWidth=2;for(let i=0;i<14;i++){ctx.save();ctx.rotate(i*Math.PI/7);ctx.fillRect(-r*.08,-r*.92,r*.16,r*.22);ctx.restore()}ctx.beginPath();ctx.arc(0,0,r*.78,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle='#090d17';ctx.beginPath();ctx.arc(0,0,r*.34,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.restore()}
function drawCutsceneCanvas(){const rect=canvas.getBoundingClientRect();ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,rect.width,rect.height);ctx.translate(offsetX,offsetY);ctx.scale(scale,scale);const biome=getBiome(),bg={tech:['#050910','#18212b'],guard:['#10050d','#48131d'],toxic:['#030d09','#19341b'],core:['#090409','#48101d']}[biome.key];const grad=ctx.createLinearGradient(0,0,0,WORLD.height);grad.addColorStop(0,bg[0]);grad.addColorStop(1,bg[1]);ctx.fillStyle=grad;ctx.fillRect(0,0,WORLD.width,WORLD.height);ctx.strokeStyle='#8aabc022';ctx.lineWidth=1;for(let x=0;x<WORLD.width;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,WORLD.height);ctx.stroke()}for(let y=0;y<WORLD.height;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(WORLD.width,y);ctx.stroke()}const t=gameTime;
  if(sector===1){drawGear(330,300,155,t*.28,'#303743');drawGear(880,250,115,-t*.38,'#252d38');ctx.fillStyle='#03060a';const rise=Math.min(1,cutsceneAge/1.5),ky=477-rise*75;ctx.beginPath();ctx.ellipse(600,ky+100,45,18,0,0,Math.PI*2);ctx.fill();ctx.fillRect(582,ky+20,36,75);ctx.fillRect(573,ky+84,19,45);ctx.fillRect(608,ky+84,19,45);ctx.beginPath();ctx.arc(600,ky+5,18,0,Math.PI*2);ctx.fill();ctx.fillStyle='#42f8e833';ctx.fillRect(0,560,WORLD.width,140)}
  else if(sector===4){ctx.save();ctx.shadowColor='#ff1c46';ctx.shadowBlur=52;ctx.fillStyle='#b51131';ctx.beginPath();ctx.ellipse(600,315,245,132,0,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle='#ff788a';ctx.lineWidth=8;ctx.stroke();const px=Math.max(-55,Math.min(55,(pointerX-600)*.12)),py=Math.max(-30,Math.min(30,(pointerY-315)*.1));ctx.fillStyle='#17050a';ctx.beginPath();ctx.ellipse(600+px,315+py,70,95,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#ffdcdb';ctx.beginPath();ctx.arc(580+px,280+py,12,0,Math.PI*2);ctx.fill();ctx.restore()}
  else if(sector===7){ctx.save();ctx.strokeStyle='#adff5b';ctx.shadowColor='#88ff49';ctx.shadowBlur=14;ctx.lineWidth=2;const jitter=Math.sin(t*35)*6;for(let i=0;i<12;i++){const x=90+i*88;ctx.beginPath();ctx.moveTo(600+jitter,0);ctx.lineTo(x,120+i%3*75);ctx.lineTo(x-28,300+i%4*58);ctx.lineTo(x+14,700);ctx.stroke()}ctx.restore();ctx.fillStyle='#afff4b18';ctx.fillRect(0,Math.sin(t*19)*WORLD.height, WORLD.width,18)}
  else if(sector===12){ctx.save();ctx.translate(600,340);ctx.rotate(t*.35);ctx.strokeStyle='#ff5c73';ctx.shadowColor='#ff1f50';ctx.shadowBlur=23;ctx.lineWidth=3;for(let ring=0;ring<5;ring++){ctx.beginPath();for(let i=0;i<=240;i++){const a=i/240*Math.PI*8,r=12+i*.76+ring*9,x=Math.cos(a+ring*.32)*r,y=Math.sin(a+ring*.32)*r;i?ctx.lineTo(x,y):ctx.moveTo(x,y)}ctx.stroke()}ctx.restore()}
  else if(biome.key==='guard'){for(let i=0;i<5;i++){const x=130+i*235;neonLine(x,90,x,610,'#ff335577',3,20);ctx.fillStyle='#ff3444';ctx.fillRect(x-14,80,28,16)}}
  else if(biome.key==='toxic'){for(let i=0;i<7;i++){const x=((i*181-t*28)%(WORLD.width+200))-100;ctx.strokeStyle='#a8ff4d88';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(x,40);ctx.lineTo(x-70,245);ctx.lineTo(x+28,420);ctx.lineTo(x-35,690);ctx.stroke()}}
  else {drawGear(320,300,120,t*.4,'#34404a');drawGear(880,380,170,-t*.26,'#27313a')}
  ctx.save();const scan=(t*48)%WORLD.height;ctx.fillStyle='#b5ffff12';ctx.fillRect(0,scan,WORLD.width,3);ctx.restore()}
function render(alpha) {
  if(screenMode==='cutscene'){drawCutsceneCanvas();return}
  const rect = canvas.getBoundingClientRect(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, rect.width, rect.height);
  ctx.translate(offsetX,offsetY);ctx.scale(scale,scale);drawBackground();ctx.save();ctx.translate(-cameraX,-cameraY);
  const zoom=zoomTicks>0?1+.03*zoomTicks/3:1;ctx.translate(WORLD.width/2,WORLD.height/2);ctx.scale(zoom,zoom);ctx.translate(-WORLD.width/2,-WORLD.height/2);
  if(screenShake>0)ctx.translate(Math.sin(gameTime*71)*screenShake*.5,Math.cos(gameTime*83)*screenShake*.5);
  drawReactorWalls();drawPlatforms();drawPlatesAndWire();drawDoorPortal();drawLasers();drawQuarks();
  activeEchoes.forEach((echo,index)=>{drawCharacter(echo,alpha,index);ctx.fillStyle=index===0?'#d0adff':index===1?'#ffd18a':'#8eeaff';ctx.font='9px "Chakra Petch",sans-serif';ctx.fillText('ЭХО 0'+(index+1)+(echo.state==='IDLE'?' · ОЖИДАНИЕ':''),echo.x-12,echo.y-8)});
  if(teleportFlashTicks>0){const a=teleportFlashTicks/10;ctx.save();ctx.globalAlpha=a;ctx.strokeStyle='#8cffff';ctx.shadowColor='#62faff';ctx.shadowBlur=24;ctx.lineWidth=3;ctx.beginPath();ctx.arc(teleportSource.x,teleportSource.y,18+(10-teleportFlashTicks)*5,0,Math.PI*2);ctx.stroke();ctx.beginPath();ctx.arc(player.x+player.w/2,player.y+player.h/2,20+(10-teleportFlashTicks)*4,0,Math.PI*2);ctx.stroke();neonLine(teleportSource.x,teleportSource.y,player.x+player.w/2,player.y+player.h/2,'#8bffffaa',2,18);ctx.restore()}
  if(shockwaveTicks>0){const radius=(9-shockwaveTicks)*105;ctx.save();ctx.globalAlpha=shockwaveTicks/9*.55;ctx.strokeStyle='#d79cff';ctx.shadowColor='#c06cff';ctx.shadowBlur=24;ctx.lineWidth=3;ctx.beginPath();ctx.arc(cameraX+WORLD.width/2,cameraY+WORLD.height/2,radius,0,Math.PI*2);ctx.stroke();ctx.restore()}
  if (shockwaveTicks > 0) { ctx.save(); ctx.globalAlpha = .16; ctx.fillStyle = '#ff3b78'; ctx.fillRect(player.x - 2, player.y, PLAYER.w, PLAYER.h); ctx.fillStyle = '#45efff'; ctx.fillRect(player.x + 2, player.y, PLAYER.w, PLAYER.h); ctx.restore(); }
  if(player.state!==PlayerState.DEAD)drawCharacter(player,alpha);drawParticles();ctx.restore();
}
function animationFrame(timestamp) {
  if (!previousTimestamp) previousTimestamp = timestamp;
  accumulator += Math.min((timestamp - previousTimestamp) / 1000, .25); previousTimestamp = timestamp;
  while (accumulator >= FIXED_DT) { physicsTick(); accumulator -= FIXED_DT; }
  render(accumulator / FIXED_DT); requestAnimationFrame(animationFrame);
}
requestAnimationFrame(animationFrame);
function focusCanvas() { window.focus(); canvas.focus(); }
canvas.addEventListener('pointerdown',focusCanvas);canvas.addEventListener('click',focusCanvas);canvas.addEventListener('pointermove',event=>{const r=canvas.getBoundingClientRect();pointerX=Math.max(0,Math.min(WORLD.width,(event.clientX-r.left-offsetX)/scale));pointerY=Math.max(0,Math.min(WORLD.height,(event.clientY-r.top-offsetY)/scale))});
const preventedCodes=new Set(['KeyW','KeyA','KeyS','KeyD','Space','Escape','ArrowLeft','ArrowRight','ArrowUp','ArrowDown']);
window.addEventListener('keydown',event=>{const code=event.code;if(preventedCodes.has(code))event.preventDefault();if(code==='Escape'){if(running){openPause();return}if(screenMode==='pause'){resumePause();return}if(screenMode==='campaign'){transition(showTitle);return}if(['victory','defeat','shop','cutscene'].includes(screenMode)){exitToCampaign();return}}if(screenMode==='cutscene'&&code==='Space'&&!event.repeat){skipCutscene();return}if(introTicks>0||!running||screenMode!=='play')return;if(code==='KeyQ'){if(!input.rewind){input.rewind=true;gameShell.classList.add('rewinding');sound('rewind')}return}if(code==='KeyF'&&!event.repeat){input.teleport=true;return}if(code==='KeyA')input.left=true;if(code==='KeyD')input.right=true;if(code==='KeyS')input.down=true;if(code==='KeyW'||code==='Space'){if(!input.jump)input.jumpPressed=true;input.jump=true}if(!event.repeat&&code==='KeyR')input.loop=true;if(!event.repeat&&code==='KeyX')input.reset=true});
window.addEventListener('keyup',event=>{const code=event.code;if(code==='KeyA')input.left=false;if(code==='KeyD')input.right=false;if(code==='KeyS')input.down=false;if(code==='KeyQ'){input.rewind=false;gameShell.classList.remove('rewinding');stopGeneratedSfx('rewind')}if(code==='KeyW'||code==='Space'){input.jump=false;if(player.vy< -3)player.vy*=.5}});
window.addEventListener('blur',()=>{input.left=false;input.right=false;input.down=false;input.jump=false;input.jumpPressed=false;input.rewind=false;input.teleport=false;stopGeneratedSfx('rewind');gameShell.classList.remove('rewinding')});
for (const button of document.querySelectorAll('[data-hold]')) {
  const direction = button.dataset.hold;
  button.addEventListener('pointerdown', event => { event.preventDefault(); focusCanvas(); button.setPointerCapture(event.pointerId); input[direction] = true; button.classList.add('pressed'); });
  const release = () => { input[direction] = false; button.classList.remove('pressed'); };
  button.addEventListener('pointerup', release); button.addEventListener('pointercancel', release); button.addEventListener('lostpointercapture', release);
}
for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('pointerdown', event => {
    event.preventDefault(); focusCanvas(); button.classList.add('pressed');
    if (button.dataset.action === 'jump') { if (!input.jump) input.jumpPressed = true; input.jump = true; }
    if (button.dataset.action === 'loop') input.loop = true; if (button.dataset.action === 'clear') input.reset = true;
  });
  const release = () => { button.classList.remove('pressed'); if (button.dataset.action === 'jump') { input.jump = false; if (player.vy < -3) player.vy *= .5; } };
  button.addEventListener('pointerup', release); button.addEventListener('pointercancel', release);
}
exitMapButton.addEventListener('click',exitToCampaign);rogueButton.addEventListener('click',startRogueRun);
startButton.textContent='КАМПАНИЯ';
startButton.addEventListener('click',()=>{if(screenMode==='title'||screenMode==='over')beginRun();else if(screenMode==='cutscene')skipCutscene()});
