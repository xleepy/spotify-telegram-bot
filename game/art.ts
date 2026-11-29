type Block = readonly [color: string, x: number, y: number, width: number, height: number]
type PixelPoint = readonly [x: number, y: number]

function bitmap(width: number, height: number, paint: (context: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not create a canvas for game artwork')
  paint(context)
  return canvas
}

function paintBlocks(context: CanvasRenderingContext2D, blocks: readonly Block[]) {
  for (const [color, x, y, width, height] of blocks) {
    context.fillStyle = color
    context.fillRect(x, y, width, height)
  }
}

function paintShape(context: CanvasRenderingContext2D, color: string, points: readonly [PixelPoint, ...PixelPoint[]]) {
  const [[x, y], ...edges] = points
  context.fillStyle = color
  context.beginPath()
  context.moveTo(x, y)
  for (const [endX, endY] of edges) context.lineTo(endX, endY)
  context.closePath()
  context.fill()
}

function steel(conduit: boolean) {
  return bitmap(64, 64, context => {
    paintBlocks(context, [
      ['#263336', 0, 0, 64, 64], ['#506765', 2, 3, 60, 57],
      ['#435957', 4, 5, 56, 52], ['#233034', 4, 10, 56, 2],
      ['#76908a', 4, 12, 56, 1], ['#344846', 8, 17, 48, 30],
      ['#526967', 9, 18, 46, 25], ['#202c31', 0, 56, 64, 8],
      ['#728583', 0, 55, 64, 1], ['#384848', 0, 59, 64, 3],
    ])

    context.fillStyle = '#a2beb718'
    for (let index = 0; index < 76; index++) {
      context.fillRect((index * 19 + 7) % 64, (index * index + 11) % 64, 4, 1)
    }

    paintBlocks(context, [
      ['#9baca4', 5, 6, 2, 2], ['#9baca4', 57, 6, 2, 2],
      ['#9baca4', 5, 51, 2, 2], ['#9baca4', 57, 51, 2, 2],
    ])

    if (conduit) {
      paintBlocks(context, [
        ['#292623', 19, 0, 26, 64], ['#684a36', 22, 0, 20, 64],
        ['#392d29', 25, 0, 14, 64], ['#b17a49', 27, 0, 2, 64],
        ['#b17a49', 35, 0, 2, 64], ['#e7a963', 26, 17, 12, 3],
        ['#ffcd90', 26, 21, 12, 1], ['#e7a963', 26, 43, 12, 3],
      ])
    }
  })
}

function bulkhead(open: boolean) {
  const light = open ? '#97f4ce' : '#ff9e5b'
  return bitmap(64, 64, context => {
    paintBlocks(context, [
      ['#171e21', 0, 0, 64, 64], ['#748280', 3, 2, 58, 62],
      ['#334846', 6, 5, 52, 59], ['#131c1e', 10, 8, 44, 56],
      ['#3b5150', 13, 12, 38, 52], ['#263937', 15, 18, 34, 46],
      ['#0f1d1c', 31, 13, 2, 51], ['#516a64', 13, 50, 38, 2],
      ['#1c2c2d', 13, 51, 38, 8], [light, 11, 9, 42, 2],
      [light, 11, 11, 2, 46], [light, 51, 11, 2, 46],
      [light, 27, 31, 10, 2], [light, 29, 34, 6, 2], [light, 31, 37, 2, 2],
    ])
  })
}

function sentry(core: string, armor: string) {
  return bitmap(30, 27, context => {
    paintBlocks(context, [
      ['#111a1e', 5, 6, 20, 15], ['#111a1e', 1, 11, 28, 8],
      ['#5f7776', 8, 3, 14, 4], ['#a3a79a', 10, 4, 10, 2],
      [armor, 6, 7, 18, 5], [armor, 4, 11, 22, 7],
      ['#1b282d', 7, 11, 16, 6], ['#653f32', 9, 12, 12, 4],
      [core, 11, 12, 8, 4], ['#fff8cd', 14, 13, 3, 2],
      ['#3b5050', 2, 14, 5, 6], ['#3b5050', 23, 14, 5, 6],
      ['#7c9288', 2, 14, 4, 2], ['#7c9288', 24, 14, 4, 2],
      ['#334747', 7, 19, 16, 4], ['#1b2a2d', 10, 22, 10, 2],
      ['#84d9bd', 6, 21, 2, 3], ['#84d9bd', 22, 21, 2, 3],
    ])
  })
}

function pulseEmitter() {
  return bitmap(104, 78, context => {
    paintShape(context, '#0b1316', [
      [42, 5], [62, 5], [69, 11], [69, 22], [77, 28], [81, 40], [88, 45],
      [92, 60], [101, 70], [104, 78], [0, 78], [3, 70], [12, 60], [16, 45],
      [23, 40], [27, 28], [35, 22], [35, 11],
    ])
    paintShape(context, '#45615e', [
      [43, 8], [61, 8], [66, 13], [66, 24], [74, 30], [78, 42], [71, 49],
      [33, 49], [26, 42], [30, 30], [38, 24], [38, 13],
    ])
    paintShape(context, '#2d4746', [[24, 43], [34, 37], [70, 37], [80, 43], [87, 61], [78, 69], [26, 69], [17, 61]])
    paintShape(context, '#617c72', [[26, 44], [34, 39], [70, 39], [78, 44], [82, 49], [22, 49]])

    paintBlocks(context, [
      ['#9cb8a8', 43, 8, 18, 2], ['#233934', 42, 11, 20, 9],
      ['#0b181b', 46, 11, 12, 7], ['#30685b', 47, 14, 10, 3], ['#b8ffe0', 50, 14, 4, 2],
      ['#283d3e', 40, 21, 24, 15], ['#648377', 41, 21, 22, 2],
      ['#102729', 44, 25, 16, 13], ['#2d655e', 46, 27, 12, 10],
      ['#76d7b6', 49, 27, 6, 9], ['#cdffe1', 51, 28, 2, 7],
      ['#213639', 29, 31, 11, 12], ['#213639', 64, 31, 11, 12],
      ['#61a997', 32, 33, 5, 3], ['#61a997', 67, 33, 5, 3],
      ['#97edce', 32, 38, 5, 2], ['#97edce', 67, 38, 5, 2],
      ['#a7b6aa', 29, 44, 4, 2], ['#a7b6aa', 71, 44, 4, 2],
    ])

    paintShape(context, '#1d2d2e', [[28, 48], [76, 48], [83, 55], [80, 68], [70, 78], [34, 78], [24, 68], [21, 55]])
    paintShape(context, '#3a5150', [[31, 50], [73, 50], [78, 55], [75, 67], [68, 75], [36, 75], [29, 67], [26, 55]])
    paintBlocks(context, [
      ['#637f73', 32, 51, 40, 2], ['#243b3b', 30, 56, 7, 9], ['#243b3b', 67, 56, 7, 9],
      ['#162b2b', 40, 54, 24, 15], ['#315b55', 42, 56, 20, 9],
      ['#8fe7c7', 44, 58, 4, 4], ['#70c6aa', 50, 58, 4, 4], ['#eab784', 56, 58, 4, 4],
      ['#4a645d', 40, 68, 24, 2], ['#809187', 34, 65, 2, 2], ['#809187', 68, 65, 2, 2],
      ['#223735', 43, 72, 18, 6], ['#162827', 45, 75, 14, 3],
    ])

    paintShape(context, '#223533', [[6, 72], [15, 60], [22, 59], [27, 63], [30, 71], [36, 78], [3, 78]])
    paintShape(context, '#223533', [[98, 72], [89, 60], [82, 59], [77, 63], [74, 71], [68, 78], [101, 78]])
    paintBlocks(context, [
      ['#52675e', 15, 63, 8, 2], ['#52675e', 81, 63, 8, 2],
      ['#40564e', 12, 67, 13, 2], ['#40564e', 79, 67, 13, 2],
      ['#2d4440', 8, 73, 20, 2], ['#2d4440', 76, 73, 20, 2],
    ])
  })
}

export function createArt() {
  return {
    steel: steel(false),
    conduit: steel(true),
    lockedExit: bulkhead(false),
    unlockedExit: bulkhead(true),
    drone: sentry('#ff9a6c', '#687f79'),
    attackingDrone: sentry('#fff0a7', '#ad7957'),
    damagedDrone: sentry('#fff1c2', '#d79a78'),
    card: bitmap(24, 16, context => {
      paintBlocks(context, [
        ['#173139', 1, 1, 22, 14], ['#8feecc', 2, 2, 20, 12],
        ['#527d6c', 2, 11, 20, 3], ['#152d2d', 14, 2, 3, 12],
        ['#fff7c8', 5, 5, 5, 5], ['#ecf5d8', 19, 4, 2, 2],
      ])
    }),
    emitter: pulseEmitter(),
  }
}
