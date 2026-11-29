const bindings = {
  forward: ['KeyW', 'ArrowUp'],
  backward: ['KeyS', 'ArrowDown'],
  left: ['KeyA'],
  right: ['KeyD'],
  turnLeft: ['ArrowLeft'],
  turnRight: ['ArrowRight'],
  fire: ['Space'],
}
const gameKeys = new Set(Object.values(bindings).flat())
const pointerEnds = ['pointerup', 'pointercancel', 'lostpointercapture']

export function createControls({ canvas, joystick, buttons, onPause }) {
  const keys = new Set()
  const heldButtons = new Map()
  let enabled = false
  let drag
  let stickPointer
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

  function setEnabled(active) {
    enabled = active
    canvas.tabIndex = active ? 0 : -1
    for (const button of buttons) button.disabled = !active
    if (active) return

    keys.clear()
    heldButtons.clear()
    for (const button of buttons) button.classList.remove('held')
    resetJoystick()
    drag = undefined
    pendingTurn = 0
    pendingShot = false
  }

  function held(action) {
    if (bindings[action].some(code => keys.has(code))) return true
    for (const button of heldButtons.values()) {
      if (button.dataset.action === action) return true
    }
    return false
  }

  function axis(positive, negative) {
    return Number(held(positive)) - Number(held(negative))
  }

  function read(seconds) {
    const input = {
      forward: axis('forward', 'backward') - stickY,
      strafe: axis('right', 'left') + stickX,
      turn: axis('turnRight', 'turnLeft') * 2.6 * seconds + pendingTurn,
      fire: held('fire') || pendingShot,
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

  canvas.addEventListener('pointerdown', event => {
    if (!enabled || drag || event.button !== 0) return
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, travel: 0 }
    canvas.setPointerCapture(event.pointerId)
  })
  canvas.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return
    const dx = event.clientX - drag.x
    const dy = event.clientY - drag.y
    pendingTurn += dx * 3.6 / canvas.clientWidth
    drag.x = event.clientX
    drag.y = event.clientY
    drag.travel += Math.hypot(dx, dy)
  })
  for (const type of pointerEnds) {
    canvas.addEventListener(type, event => {
      if (drag?.id !== event.pointerId) return
      if (type === 'pointerup' && drag.travel < 4) pendingShot = true
      drag = undefined
    })
  }

  function updateJoystick(event) {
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

  for (const button of buttons) {
    button.addEventListener('pointerdown', event => {
      if (!enabled || event.button !== 0) return
      event.preventDefault()
      button.setPointerCapture(event.pointerId)
      heldButtons.set(event.pointerId, button)
      button.classList.add('held')
      if (button.dataset.action === 'fire') pendingShot = true
    })

    for (const type of pointerEnds) {
      button.addEventListener(type, event => {
        heldButtons.delete(event.pointerId)
        button.classList.toggle('held', [...heldButtons.values()].includes(button))
      })
    }
  }

  setEnabled(false)
  return { setEnabled, read }
}
