import { createFloorPlan, isWall, tileAt, type FloorPlan, type Point } from './floor-plan.js'

export interface MissionControls {
  forward: number
  strafe: number
  turn: number
  fire: boolean
}

export type MissionResult = 'playing' | 'lost' | 'won'

interface Player extends Point {
  angle: number
  health: number
}

interface Drone extends Point {
  health: number
  attackIn: number
  attackFlash: number
  hitFlash: number
}

export interface Mission {
  readonly floorPlan: FloorPlan
  readonly player: Player
  readonly drones: readonly Drone[]
  hasCard: boolean
  nearExit: boolean
  fireCooldown: number
  pulse: number
  damageFlash: number
  elapsed: number
  stride: number
}

const PLAYER_SPEED = 3.4
const PLAYER_RADIUS = 0.2
const DRONE_RADIUS = 0.27
const DRONE_ATTACK_RANGE = 2.85
const DRONE_WINDUP = 0.65

function canOccupy(tiles: FloorPlan['tiles'], x: number, y: number, radius: number) {
  const left = Math.floor(x - radius)
  const right = Math.floor(x + radius)
  const top = Math.floor(y - radius)
  const bottom = Math.floor(y + radius)
  return !isWall(tileAt(tiles, left, top)) && !isWall(tileAt(tiles, right, top)) &&
    !isWall(tileAt(tiles, left, bottom)) && !isWall(tileAt(tiles, right, bottom))
}

function move(tiles: FloorPlan['tiles'], actor: Point, dx: number, dy: number, radius: number) {
  if (canOccupy(tiles, actor.x + dx, actor.y, radius)) actor.x += dx
  if (canOccupy(tiles, actor.x, actor.y + dy, radius)) actor.y += dy
}

// The ray is (x, y) + (dx, dy) * depth. A ray aimed at a point reaches it at depth 1.
export function castRay(tiles: FloorPlan['tiles'], x: number, y: number, dx: number, dy: number) {
  let column = Math.floor(x)
  let row = Math.floor(y)
  const stepX = dx < 0 ? -1 : 1
  const stepY = dy < 0 ? -1 : 1
  const strideX = Math.abs(1 / dx)
  const strideY = Math.abs(1 / dy)
  let nextX = (dx < 0 ? x - column : column + 1 - x) * strideX
  let nextY = (dy < 0 ? y - row : row + 1 - y) * strideY

  while (true) {
    const acrossColumn = nextX < nextY
    const depth = acrossColumn ? nextX : nextY
    if (acrossColumn) {
      column += stepX
      nextX += strideX
    } else {
      row += stepY
      nextY += strideY
    }

    const tile = tileAt(tiles, column, row)
    if (isWall(tile)) {
      const hit = acrossColumn ? y + dy * depth : x + dx * depth
      return { depth, tile, acrossColumn, offset: hit - Math.floor(hit) }
    }
  }
}

function hasLineOfSight(tiles: FloorPlan['tiles'], from: Readonly<Point>, to: Readonly<Point>) {
  return castRay(tiles, from.x, from.y, to.x - from.x, to.y - from.y).depth >= 1
}

export function createMission(floorPlan: FloorPlan = createFloorPlan()): Mission {
  return {
    floorPlan,
    player: { ...floorPlan.entrance, angle: -1.39, health: 100 },
    drones: floorPlan.droneStations.map(station => ({
      ...station,
      health: 2,
      attackIn: DRONE_WINDUP,
      attackFlash: 0,
      hitFlash: 0,
    })),
    hasCard: false,
    nearExit: false,
    fireCooldown: 0,
    pulse: 0,
    damageFlash: 0,
    elapsed: 0,
    stride: 0,
  }
}

function movePlayer(mission: Mission, { forward, strafe, turn }: MissionControls, seconds: number) {
  const { player } = mission
  player.angle += turn
  if (!forward && !strafe) return

  const x = player.x
  const y = player.y
  const cos = Math.cos(player.angle)
  const sin = Math.sin(player.angle)
  const step = PLAYER_SPEED * seconds / Math.max(1, Math.hypot(forward, strafe))
  move(mission.floorPlan.tiles, player, (cos * forward - sin * strafe) * step, (sin * forward + cos * strafe) * step, PLAYER_RADIUS)
  mission.stride += Math.hypot(player.x - x, player.y - y)
}

function firePulse(mission: Mission) {
  const { player, floorPlan } = mission
  const cos = Math.cos(player.angle)
  const sin = Math.sin(player.angle)
  let closestDepth = Infinity
  let target: Drone | undefined

  for (const drone of mission.drones) {
    if (!drone.health) continue
    const dx = drone.x - player.x
    const dy = drone.y - player.y
    const depth = dx * cos + dy * sin
    const side = Math.abs(dy * cos - dx * sin)
    if (depth <= 0 || depth >= closestDepth || side > DRONE_RADIUS || !hasLineOfSight(floorPlan.tiles, player, drone)) continue
    closestDepth = depth
    target = drone
  }

  mission.fireCooldown = 0.27
  mission.pulse = 0.1
  if (target) {
    target.health--
    target.hitFlash = 0.14
  }
}

function advanceDrone(drone: Drone, mission: Mission, seconds: number) {
  if (!drone.health) return
  drone.hitFlash = Math.max(0, drone.hitFlash - seconds)
  drone.attackFlash = Math.max(0, drone.attackFlash - seconds)

  const { player, floorPlan } = mission
  const dx = player.x - drone.x
  const dy = player.y - drone.y
  const distance = Math.hypot(dx, dy)
  if (distance > 7 || !hasLineOfSight(floorPlan.tiles, drone, player)) {
    drone.attackIn = DRONE_WINDUP
    return
  }

  if (distance > DRONE_ATTACK_RANGE) {
    const step = seconds * 1.3 / distance
    move(floorPlan.tiles, drone, dx * step, dy * step, DRONE_RADIUS)
    drone.attackIn = DRONE_WINDUP
    return
  }

  drone.attackIn -= seconds
  if (drone.attackIn <= 0) {
    drone.attackIn = 1.1
    drone.attackFlash = 0.16
    mission.damageFlash = 0.2
    player.health = Math.max(0, player.health - 12)
  }
}

function updateObjective(mission: Mission) {
  const { player } = mission
  const { accessCard, exit } = mission.floorPlan
  if (Math.hypot(player.x - accessCard.x, player.y - accessCard.y) < 0.48) mission.hasCard = true

  const exitColumn = Math.floor(exit.x)
  const exitRow = Math.floor(exit.y)
  const tileDistance = Math.abs(Math.floor(player.x) - exitColumn) + Math.abs(Math.floor(player.y) - exitRow)
  mission.nearExit = tileDistance === 1 && Math.hypot(player.x - exit.x, player.y - exit.y) < 0.96
}

export function advanceMission(mission: Mission, controls: MissionControls, seconds: number): MissionResult {
  mission.elapsed += seconds
  mission.fireCooldown = Math.max(0, mission.fireCooldown - seconds)
  mission.pulse = Math.max(0, mission.pulse - seconds)
  mission.damageFlash = Math.max(0, mission.damageFlash - seconds)

  movePlayer(mission, controls, seconds)
  if (controls.fire && !mission.fireCooldown) firePulse(mission)
  for (const drone of mission.drones) advanceDrone(drone, mission, seconds)
  updateObjective(mission)

  if (!mission.player.health) return 'lost'
  if (mission.hasCard && mission.nearExit) return 'won'
  return 'playing'
}
