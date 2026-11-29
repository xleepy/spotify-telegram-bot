import { createControls } from './controls.js'
import { createDisplay } from './display.js'
import { advanceMission, createMission } from './level.js'

const canvas = document.querySelector('#view')
const cover = document.querySelector('#cover')
const coverTitle = document.querySelector('#cover-title')
const briefing = document.querySelector('#briefing')
const playButton = document.querySelector('#play')
const pauseButton = document.querySelector('#pause')
const soundButton = document.querySelector('#sound')
const healthBar = document.querySelector('#health')
const healthNumber = document.querySelector('#health-number')
const objective = document.querySelector('#objective')
const droneCount = document.querySelector('#drones')
const joystick = document.querySelector('#joystick')
const fireButton = document.querySelector('#fire')
const telegram = window.Telegram?.WebApp
const inTelegram = telegram?.platform && telegram.platform !== 'unknown'

const overlays = {
  paused: { title: 'Paused', text: 'Your run is waiting.', button: 'Resume' },
  won: { title: 'Exit reached', text: 'You recovered the access card and escaped the relay station.', button: 'Play again' },
  lost: { title: 'Signal lost', text: 'The station’s drones caught up with you.', button: 'Try again' },
}

const draw = createDisplay(canvas)
const controls = createControls({ canvas, joystick, fireButton, onPause: pause })
let mission = createMission()
let mode = 'ready'
let frame
let lastFrame
let fullscreenTimer
let audioContext
let soundEnabled = false

function playSound(from, to, duration) {
  if (!soundEnabled || audioContext?.state !== 'running') return

  const now = audioContext.currentTime
  const oscillator = audioContext.createOscillator()
  const gain = audioContext.createGain()
  oscillator.type = 'triangle'
  oscillator.frequency.setValueAtTime(from, now)
  oscillator.frequency.exponentialRampToValueAtTime(to, now + duration)
  gain.gain.setValueAtTime(0.05, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
  oscillator.connect(gain).connect(audioContext.destination)
  oscillator.start(now)
  oscillator.stop(now + duration)
}

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text
}

function updateHud() {
  const { player, drones, hasCard, nearExit } = mission
  if (healthBar.value !== player.health) {
    healthBar.value = player.health
    healthBar.classList.toggle('low', player.health <= 36)
    setText(healthNumber, String(player.health))
  }

  let instruction = 'Find the access card'
  if (mode === 'won') instruction = 'Station escaped'
  else if (hasCard) instruction = 'Access granted · Reach the exit'
  else if (nearExit) instruction = 'Exit locked · Find the access card'
  setText(objective, instruction)

  const activeDrones = drones.filter(drone => drone.health > 0).length
  setText(droneCount, `${activeDrones} ${activeDrones === 1 ? 'drone' : 'drones'} active`)
}

function render() {
  draw?.(mission, mode !== 'ready')
}

function showOverlay(nextMode) {
  mode = nextMode
  cancelAnimationFrame(frame)
  controls.setEnabled(false)

  const { title, text, button: label } = overlays[mode]
  coverTitle.textContent = title
  briefing.textContent = text
  playButton.textContent = label
  cover.hidden = false
  pauseButton.hidden = true
  updateHud()
  playButton.focus({ preventScroll: true })
}

function tick(now) {
  const seconds = lastFrame === undefined ? 0 : Math.min(0.05, (now - lastFrame) / 1000)
  lastFrame = now
  const { health } = mission.player
  const { pulse, hasCard } = mission

  const result = advanceMission(mission, controls.read(seconds), seconds)

  if (mission.pulse > pulse) playSound(260, 65, 0.12)
  if (mission.player.health < health) playSound(115, 47, 0.18)
  if (mission.hasCard && !hasCard) playSound(330, 740, 0.19)

  render()
  if (result === 'playing') {
    updateHud()
    frame = requestAnimationFrame(tick)
  } else {
    showOverlay(result)
  }
}

function waitForFullscreen(milliseconds) {
  clearTimeout(fullscreenTimer)
  fullscreenTimer = setTimeout(() => {
    fullscreenTimer = undefined
    if (document.hidden || (inTelegram && telegram.isActive === false)) pause()
  }, milliseconds)
}

function fullscreenSettled() {
  if (fullscreenTimer !== undefined) waitForFullscreen(350)
}

function pauseOnBlur() {
  if (fullscreenTimer === undefined) pause()
}

function enterFullscreen() {
  if (inTelegram) {
    if (telegram.isVersionAtLeast('8.0') && !telegram.isFullscreen) {
      telegram.setHeaderColor('#101719')
      waitForFullscreen(1500)
      telegram.requestFullscreen()
    }
  } else if (document.fullscreenEnabled && !document.fullscreenElement) {
    waitForFullscreen(1500)
    void document.documentElement.requestFullscreen().then(fullscreenSettled, fullscreenSettled)
  }
}

function play() {
  if (!draw || mode === 'playing') return
  if (mode === 'ready') enterFullscreen()
  if (mode === 'lost') mission = createMission(mission.floorPlan)
  if (mode === 'won') mission = createMission()
  mode = 'playing'
  cover.hidden = true
  pauseButton.hidden = false
  controls.setEnabled(true)
  canvas.focus({ preventScroll: true })
  updateHud()
  render()
  lastFrame = undefined
  frame = requestAnimationFrame(tick)
}

function pause() {
  if (mode === 'playing') showOverlay('paused')
}

playButton.addEventListener('click', play)
pauseButton.addEventListener('click', pause)
window.addEventListener('blur', pauseOnBlur)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseOnBlur()
})

if (window.AudioContext) {
  soundButton.hidden = false
  soundButton.addEventListener('click', async () => {
    soundEnabled = !soundEnabled
    soundButton.setAttribute('aria-pressed', String(soundEnabled))
    if (soundEnabled) {
      try {
        audioContext ??= new AudioContext()
        await audioContext.resume()
      } catch {
        soundEnabled = false
        soundButton.setAttribute('aria-pressed', 'false')
      }
    }
  })
}

if (draw) {
  new ResizeObserver(render).observe(canvas)
  render()
} else {
  playButton.disabled = true
  briefing.textContent = 'This device could not open the game canvas.'
}

telegram?.ready()
if (inTelegram) document.documentElement.dataset.telegram = 'true'
telegram?.expand()
telegram?.onEvent('fullscreenChanged', fullscreenSettled)
telegram?.onEvent('fullscreenFailed', fullscreenSettled)
telegram?.onEvent('deactivated', pauseOnBlur)
if (telegram?.isVersionAtLeast('7.7')) telegram.disableVerticalSwipes()
