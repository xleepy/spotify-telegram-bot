import { createArt } from './art.js'
import { isWall, type Point, type WallTile } from './floor-plan.js'
import { castRay, type Mission } from './level.js'

interface Camera extends Point {
  cos: number
  sin: number
  focal: number
  horizon: number
}

interface Sprite extends Point {
  image: HTMLCanvasElement
  height: number
  elevation: number
}

function drawSurfaces(context: CanvasRenderingContext2D, surface: ImageData, camera: Camera) {
  const { width, height, data } = surface
  const { x, y, cos, sin, focal, horizon } = camera

  for (let row = 0; row < horizon; row++) {
    const depth = focal * 0.5 / (row + 0.5)
    const stepX = -sin * depth / focal
    const stepY = cos * depth / focal
    let worldX = x + cos * depth - stepX * width / 2
    let worldY = y + sin * depth - stepY * width / 2
    let top = (horizon - row - 1) * width * 4
    let bottom = (horizon + row) * width * 4
    const light = Math.max(0, 1 - depth / 19)

    for (let column = 0; column < width; column++) {
      const tileX = Math.floor(worldX)
      const tileY = Math.floor(worldY)
      const u = worldX - tileX
      const v = worldY - tileY
      const seam = u < 0.045 || v < 0.045
      const checkered = (tileX + tileY) & 1
      const lamp = ((tileX + 2 * tileY) & 3) === 0 && u > 0.31 && u < 0.69 && v > 0.34 && v < 0.66
      const floorLight = light * (seam ? 8 : 27 + 8 * checkered)
      const ceilingLight = light * (lamp ? 131 : seam ? 3 : 15 + 5 * checkered)

      data[top] = 9 + ceilingLight * 0.77
      data[top + 1] = 17 + ceilingLight
      data[top + 2] = 18 + ceilingLight * 0.88
      data[top + 3] = 255
      data[bottom] = 11 + floorLight * 0.85
      data[bottom + 1] = 18 + floorLight
      data[bottom + 2] = 19 + floorLight * 0.87
      data[bottom + 3] = 255

      top += 4
      bottom += 4
      worldX += stepX
      worldY += stepY
    }
  }

  context.putImageData(surface, 0, 0)
}

function drawWalls(
  context: CanvasRenderingContext2D,
  camera: Camera,
  depths: Float32Array,
  tiles: Mission['floorPlan']['tiles'],
  textures: Record<WallTile, HTMLCanvasElement>,
) {
  const { x, y, cos, sin, focal, horizon } = camera
  const width = depths.length

  for (let column = 0; column < width; column++) {
    const spread = (column + 0.5 - width / 2) / focal
    const hit = castRay(tiles, x, y, cos - sin * spread, sin + cos * spread)
    const height = Math.ceil(focal / hit.depth)
    const top = Math.floor(horizon - height / 2)
    const texture = textures[hit.tile]
    const strip = Math.floor(hit.offset * texture.width)

    depths[column] = hit.depth
    context.drawImage(texture, strip, 0, 1, texture.height, column, top, 1, height)
    context.fillStyle = '#0b1517'
    context.globalAlpha = Math.min(0.94, 0.045 + hit.depth * 0.036 + (hit.acrossColumn ? 0.15 : 0))
    context.fillRect(column, top, 1, height)
    context.globalAlpha = 1
  }
}

function drawObjects(
  context: CanvasRenderingContext2D,
  camera: Camera,
  depths: Float32Array,
  mission: Mission,
  art: ReturnType<typeof createArt>,
) {
  const objects: Sprite[] = []
  for (const drone of mission.drones) {
    if (!drone.health) continue
    let image = art.drone
    if (drone.attackFlash) image = art.attackingDrone
    if (drone.hitFlash) image = art.damagedDrone
    const bob = Math.sin(mission.elapsed * 5 + drone.x * 2) * 0.04
    objects.push({ x: drone.x, y: drone.y, image, height: 0.52, elevation: 0.49 + bob })
  }
  if (!mission.hasCard) {
    const elevation = 0.17 + Math.sin(mission.elapsed * 4) * 0.03
    objects.push({ ...mission.floorPlan.accessCard, image: art.card, height: 0.22, elevation })
  }

  const { x, y, cos, sin, focal, horizon } = camera
  const visible: Array<Sprite & { depth: number; side: number }> = []
  for (const object of objects) {
    const dx = object.x - x
    const dy = object.y - y
    const depth = dx * cos + dy * sin
    if (depth <= 0.15) continue
    visible.push({ ...object, depth, side: dy * cos - dx * sin })
  }
  visible.sort((a, b) => b.depth - a.depth)

  for (const object of visible) {
    const { image, depth, side, elevation } = object
    const scale = focal / depth
    const height = Math.ceil(object.height * scale)
    const width = Math.ceil(height * image.width / image.height)
    const left = Math.floor(depths.length / 2 + side * scale - width / 2)
    const top = Math.floor(horizon + (0.5 - elevation) * scale - height / 2)

    context.globalAlpha = Math.max(0.25, 1 - depth * 0.05)
    for (let column = Math.max(left, 0); column < Math.min(left + width, depths.length); column++) {
      if (depth >= depths[column]) continue
      const strip = Math.floor((column - left) * image.width / width)
      context.drawImage(image, strip, 0, 1, image.height, column, top, 1, height)
    }
    context.globalAlpha = 1
  }
}

function drawScanner(context: CanvasRenderingContext2D, scanner: HTMLCanvasElement, mission: Mission, camera: Camera) {
  const { tiles, accessCard, exit } = mission.floorPlan
  const columns = tiles[0].length
  const tileSize = Math.floor(Math.min(scanner.width / columns, scanner.height / tiles.length))
  const left = Math.floor((scanner.width - columns * tileSize) / 2)
  const top = Math.floor((scanner.height - tiles.length * tileSize) / 2)
  context.clearRect(0, 0, scanner.width, scanner.height)
  context.fillStyle = '#435b59'

  for (const [row, line] of tiles.entries()) {
    for (let column = 0; column < line.length; column++) {
      if (isWall(line[column])) context.fillRect(left + column * tileSize, top + row * tileSize, tileSize, tileSize)
    }
  }

  const target = mission.hasCard ? exit : accessCard
  context.fillStyle = '#96efce'
  context.fillRect(left + target.x * tileSize - 2, top + target.y * tileSize - 2, 4, 4)
  context.strokeStyle = '#fff2cb'
  context.fillStyle = '#fff2cb'
  const x = left + camera.x * tileSize
  const y = top + camera.y * tileSize
  context.fillRect(x - 1, y - 1, 2, 2)
  context.beginPath()
  context.moveTo(x, y)
  context.lineTo(x + 5 * camera.cos, y + 5 * camera.sin)
  context.stroke()
}

function drawPlayerView(
  context: CanvasRenderingContext2D,
  camera: Camera,
  width: number,
  height: number,
  mission: Mission,
  emitter: HTMLCanvasElement,
) {
  const center = width / 2
  const crosshairY = camera.horizon
  const scale = Math.min(1.35, height * 0.39 / emitter.height, width * 0.4 / emitter.width)
  const bob = Math.sin(mission.stride * 10) * 2
  const kick = mission.pulse * 64
  const top = height - emitter.height * scale + bob + kick

  if (mission.pulse) {
    context.globalAlpha = Math.min(1, mission.pulse * 16)
    context.fillStyle = '#96efce'
    context.fillRect(center - 11 * scale, top + 4 * scale, 22 * scale, 4 * scale)
    context.fillRect(center - 9 * scale, top - 5 * scale, 3 * scale, 4 * scale)
    context.fillRect(center + 7 * scale, top - 9 * scale, 2 * scale, 5 * scale)
    context.fillStyle = '#efffd9'
    context.fillRect(center - 3 * scale, top - 10 * scale, 6 * scale, 22 * scale)
    context.globalAlpha = 1
  }
  context.drawImage(emitter, center - emitter.width * scale / 2, top, emitter.width * scale, emitter.height * scale)

  if (mission.damageFlash) {
    context.globalAlpha = mission.damageFlash * 1.8
    context.fillStyle = '#a23e26'
    context.fillRect(0, 0, width, height)
    context.globalAlpha = 1
  }

  context.fillStyle = '#0a1518'
  context.fillRect(center - 6, crosshairY - 1, 12, 2)
  context.fillRect(center - 1, crosshairY - 6, 2, 12)
  context.fillStyle = '#efffd9'
  context.fillRect(center - 5, crosshairY, 11, 1)
  context.fillRect(center, crosshairY - 5, 1, 11)
}

export function createDisplay(canvas: HTMLCanvasElement, scanner: HTMLCanvasElement) {
  const context = canvas.getContext('2d', { alpha: false })
  if (!context) return undefined

  const scannerContext = scanner.getContext('2d')
  const art = createArt()
  let buffers: { surface: ImageData; depths: Float32Array } | undefined

  return (mission: Mission, showControls: boolean) => {
    if (!canvas.clientWidth || !canvas.clientHeight) return
    const ratio = canvas.clientWidth / canvas.clientHeight
    const width = 2 * Math.max(1, Math.floor(Math.min(432, 400 * ratio) / 2))
    const height = 2 * Math.max(1, Math.round(width / ratio / 2))
    if (!buffers || buffers.surface.width !== width || buffers.surface.height !== height) {
      canvas.width = width
      canvas.height = height
      context.imageSmoothingEnabled = false
      buffers = { surface: context.createImageData(width, height), depths: new Float32Array(width) }
    }

    const { surface, depths } = buffers
    const { x, y, angle } = mission.player
    const portraitFocal = Math.min(height * 0.72, width / (2 * 0.48))
    const focal = Math.max(width / (2 * 0.66), portraitFocal)
    const camera = { x, y, cos: Math.cos(angle), sin: Math.sin(angle), focal, horizon: height / 2 }
    drawSurfaces(context, surface, camera)
    drawWalls(context, camera, depths, mission.floorPlan.tiles, {
      '#': art.steel,
      '%': art.conduit,
      X: mission.hasCard ? art.unlockedExit : art.lockedExit,
    })
    drawObjects(context, camera, depths, mission, art)
    if (showControls) drawPlayerView(context, camera, width, height, mission, art.emitter)
    if (scannerContext && !scanner.hidden) drawScanner(scannerContext, scanner, mission, camera)
  }
}
