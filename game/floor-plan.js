const columns = 3
const sectorSize = 6
const width = columns * sectorSize + 1
const lobby = [
  '#########....######',
  '############.######',
  '#....%............#',
  '#.................#',
  'X.................#',
  '#.................#',
  '###################',
]
const lobbyTop = 2 * sectorSize
const entrance = { x: 10.5, y: lobbyTop + 4.5 }
const exit = { x: 0.5, y: lobbyTop + 4.5 }
const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]]

const rooms = Array.from({ length: 2 * columns }, (_, index) => ({
  x: 3 + (index % columns) * sectorSize,
  y: 3 + Math.floor(index / columns) * sectorSize,
}))
const entranceRoom = rooms[columns + 1]

export function tileAt(tiles, column, row) {
  return tiles[row]?.[column] ?? '#'
}

export function isWall(tile) {
  return tile === '#' || tile === '%' || tile === 'X'
}

function pick(values, random) {
  return values[Math.floor(random() * values.length)]
}

function carve(tiles, left, top, right, bottom) {
  for (let row = top; row <= bottom; row++) {
    for (let column = left; column <= right; column++) tiles[row][column] = '.'
  }
}

function carveRoom(tiles, { x, y }, random) {
  const left = x - 1 - Math.floor(random() * 2)
  const top = y - 1 - Math.floor(random() * 2)
  const right = x + 1 + Math.floor(random() * 2)
  const bottom = y + 1 + Math.floor(random() * 2)
  carve(tiles, left, top, right, bottom)
}

function openPassage(tiles, { from, to }) {
  carve(tiles, Math.min(from.x, to.x), Math.min(from.y, to.y), Math.max(from.x, to.x), Math.max(from.y, to.y))
}

function connectRooms(tiles, random) {
  const passages = []
  for (const [index, from] of rooms.entries()) {
    if (index % columns < columns - 1) passages.push({ from, to: rooms[index + 1] })
    if (index < columns) passages.push({ from, to: rooms[index + columns] })
  }

  const connected = new Set([entranceRoom])
  while (connected.size < rooms.length) {
    const available = passages.filter(({ from, to }) => connected.has(from) !== connected.has(to))
    const passage = pick(available, random)
    openPassage(tiles, passage)
    connected.add(passage.from)
    connected.add(passage.to)
    passages.splice(passages.indexOf(passage), 1)
  }

  if (random() < 0.6) openPassage(tiles, pick(passages, random))
}

function walkingDistances(tiles, start) {
  const distances = tiles.map(row => row.map(() => -1))
  const queue = [{ x: Math.floor(start.x), y: Math.floor(start.y) }]
  distances[queue[0].y][queue[0].x] = 0

  for (let head = 0; head < queue.length; head++) {
    const { x, y } = queue[head]
    for (const [dx, dy] of directions) {
      const nextX = x + dx
      const nextY = y + dy
      if (isWall(tileAt(tiles, nextX, nextY)) || distances[nextY][nextX] !== -1) continue
      distances[nextY][nextX] = distances[y][x] + 1
      queue.push({ x: nextX, y: nextY })
    }
  }
  return distances
}

export function createFloorPlan(random = Math.random) {
  const tiles = Array.from({ length: lobbyTop }, () => Array(width).fill('#'))
  tiles.push(...lobby.map(row => [...row]))
  for (const room of rooms) carveRoom(tiles, room, random)
  connectRooms(tiles, random)
  carve(tiles, entranceRoom.x, entranceRoom.y, entranceRoom.x, lobbyTop)

  for (let row = 1; row < lobbyTop; row++) {
    for (let column = 1; column < width - 1; column++) {
      if (tiles[row][column] === '#' && random() < 0.14) tiles[row][column] = '%'
    }
  }

  const distances = walkingDistances(tiles, entrance)
  const candidates = rooms.filter(room => room !== entranceRoom)
  candidates.sort((a, b) => distances[b.y][b.x] - distances[a.y][a.x])
  const cardRoom = pick(candidates.slice(0, 2), random)
  const droneStations = candidates.filter(room => room !== cardRoom).map(({ x, y }) => {
    const [dx, dy] = pick(directions, random)
    return { x: x + dx + 0.5, y: y + dy + 0.5 }
  })

  return {
    tiles: tiles.map(row => row.join('')),
    entrance,
    exit,
    accessCard: { x: cardRoom.x + 0.5, y: cardRoom.y + 0.5 },
    droneStations,
  }
}
