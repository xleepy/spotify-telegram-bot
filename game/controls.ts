import type { MissionControls } from './level.js'

interface ControlOptions {
  canvas: HTMLCanvasElement
  joystick: HTMLElement
  fireButton: HTMLButtonElement
  onPause: () => void
}

interface AimDrag {
  id: number
  x: number
  y: number
  travel: number
}

const bindings = {
  forward: ['KeyW', 'ArrowUp'],
  backward: ['KeyS', 'ArrowDown'],
  left: ['KeyA'],
  right: ['KeyD'],
  turnLeft: ['ArrowLeft'],
  turnRight: ['ArrowRight'],
  fire: ['Space'],
}
type Action = keyof typeof bindings

const gameKeys = new Set(Object.values(bindings).flat())
const pointerEnds = ['pointerup', 'pointercancel', 'lostpointercapture'] as const
const mouseTurnPerPixel = 0.0032

export function createControls({ canvas, joystick, fireButton, onPause }: ControlOptions) {
  const keys = new Set<string>()
  let enabled = false
  let drag: AimDrag | undefined
  let mouseX: number | undefined
  let mouseLocked = false
  let canLockMouse = typeof canvas.requestPointerLock === 'function'
  let stickPointer: number | undefined
  let firePointer: number | undefined
  let stickX = 0
  let stickY = 0
  let pendingTurn = 0
  let pendingShot = false

  function resetJoystick() {
    stickPointer = undefined
    stickX = 0
    stickY = 0
    joystick.classList.remove('held')
    joystick.style.removeProperty('--stick-x')
    joystick.style.removeProperty('--stick-y')
  }

  function setEnabled(active: boolean) {
    enabled = active
    canvas.tabIndex = active ? 0 : -1
    fireButton.disabled = !active
    if (active) return

    keys.clear()
    firePointer = undefined
    fireButton.classList.remove('held')
    resetJoystick()
    drag = undefined
    mouseX = undefined
    pendingTurn = 0
    pendingShot = false
    if (document.pointerLockElement === canvas) document.exitPointerLock()
  }

  function held(action: Action) {
    return bindings[action].some(code => keys.has(code))
  }

  function axis(positive: Action, negative: Action) {
    return Number(held(positive)) - Number(held(negative))
  }

  function read(seconds: number): MissionControls {
    const input = {
      forward: axis('forward', 'backward') - stickY,
      strafe: axis('right', 'left') + stickX,
      turn: axis('turnRight', 'turnLeft') * 2.6 * seconds + pendingTurn,
      fire: held('fire') || firePointer !== undefined || pendingShot,
    }
    pendingTurn = 0
    pendingShot = false
    return input
  }

  window.addEventListener('keydown', event => {
    if (!enabled || event.ctrlKey || event.altKey || event.metaKey) return
    if (event.code === 'Escape') {
      onPause()
      return
    }
    if (!gameKeys.has(event.code)) return
    if (event.code === 'Space' && event.target instanceof HTMLButtonElement) return

    event.preventDefault()
    keys.add(event.code)
    if (event.code === 'Space' && !event.repeat) pendingShot = true
  })
  window.addEventListener('keyup', event => keys.delete(event.code))

  function disableMouseLock() {
    canLockMouse = false
  }

  function requestMouseLock() {
    if (!canLockMouse || document.pointerLockElement) return
    try {
      const request = canvas.requestPointerLock()
      void request?.catch(disableMouseLock)
    } catch {
      disableMouseLock()
    }
  }

  document.addEventListener('pointerlockerror', disableMouseLock)
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas
    const released = mouseLocked && !locked
    mouseLocked = locked
    mouseX = undefined
    if (locked && !enabled) document.exitPointerLock()
    if (released && enabled) onPause()
  })
  document.addEventListener('mousemove', event => {
    if (enabled && mouseLocked) pendingTurn += event.movementX * mouseTurnPerPixel
  })

  canvas.addEventListener('pointerdown', event => {
    if (!enabled || event.button !== 0) return
    if (event.pointerType === 'mouse') {
      pendingShot = true
      requestMouseLock()
      return
    }
    if (drag) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, travel: 0 }
    canvas.setPointerCapture(event.pointerId)
  })
  canvas.addEventListener('pointermove', event => {
    if (!enabled) return
    if (event.pointerType === 'mouse') {
      if (!mouseLocked && mouseX !== undefined) pendingTurn += (event.clientX - mouseX) * mouseTurnPerPixel
      mouseX = event.clientX
      return
    }
    if (drag?.id !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    pendingTurn += dx * 3.6 / canvas.clientWidth
    drag.x = event.clientX
    drag.y = event.clientY
    drag.travel += Math.hypot(dx, dy)
  })
  canvas.addEventListener('pointerleave', () => { mouseX = undefined })
  for (const type of pointerEnds) {
    canvas.addEventListener(type, event => {
      if (drag?.id !== event.pointerId) return
      if (type === 'pointerup' && drag.travel < 4) pendingShot = true
      drag = undefined
    })
  }

  function updateJoystick(event: PointerEvent) {
    const bounds = joystick.getBoundingClientRect()
    const radius = bounds.width * 0.28
    if (!radius) return

    const x = (event.clientX - bounds.left - bounds.width / 2) / radius
    const y = (event.clientY - bounds.top - bounds.height / 2) / radius
    const distance = Math.hypot(x, y)
    const clamp = Math.max(1, distance)
    const deadZone = 0.14
    const power = Math.max(0, (Math.min(1, distance) - deadZone) / (1 - deadZone))
    if (distance) {
      stickX = x / distance * power
      stickY = y / distance * power
    } else {
      stickX = 0
      stickY = 0
    }

    joystick.style.setProperty('--stick-x', `${x / clamp * radius}px`)
    joystick.style.setProperty('--stick-y', `${y / clamp * radius}px`)
  }

  joystick.addEventListener('pointerdown', event => {
    if (!enabled || stickPointer !== undefined || event.button !== 0) return
    event.preventDefault()
    joystick.setPointerCapture(event.pointerId)
    joystick.classList.add('held')
    stickPointer = event.pointerId
    updateJoystick(event)
  })
  joystick.addEventListener('pointermove', event => {
    if (stickPointer === event.pointerId) updateJoystick(event)
  })
  for (const type of pointerEnds) {
    joystick.addEventListener(type, event => {
      if (stickPointer === event.pointerId) resetJoystick()
    })
  }

  fireButton.addEventListener('pointerdown', event => {
    if (!enabled || firePointer !== undefined || event.button !== 0) return
    event.preventDefault()
    fireButton.setPointerCapture(event.pointerId)
    firePointer = event.pointerId
    fireButton.classList.add('held')
    pendingShot = true
  })
  fireButton.addEventListener('click', event => {
    if (enabled && event.detail === 0) pendingShot = true
  })
  for (const type of pointerEnds) {
    fireButton.addEventListener(type, event => {
      if (firePointer !== event.pointerId) return
      firePointer = undefined
      fireButton.classList.remove('held')
    })
  }

  setEnabled(false)
  return { setEnabled, read }
}
