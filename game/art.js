function bitmap(width, height, paint) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  paint(canvas.getContext('2d'))
  return canvas
}

function paintBlocks(context, blocks) {
  for (const [color, x, y, width, height] of blocks) {
    context.fillStyle = color
    context.fillRect(x, y, width, height)
  }
}

function steel(conduit) {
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

function bulkhead(open) {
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

function sentry(core, armor) {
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
    emitter: bitmap(86, 66, context => {
      paintBlocks(context, [
        ['#111a1a', 12, 31, 62, 35], ['#111a1a', 25, 18, 36, 48],
        ['#19292a', 32, 9, 22, 42], ['#304746', 36, 8, 14, 24],
        ['#73928c', 39, 8, 8, 20], ['#182625', 38, 14, 10, 25],
        ['#4e6763', 27, 19, 8, 31], ['#4e6763', 51, 19, 8, 31],
        ['#8feecc', 30, 20, 3, 12], ['#8feecc', 53, 20, 3, 12],
        ['#253735', 17, 34, 52, 32], ['#3a524e', 20, 33, 46, 10],
        ['#647f76', 24, 32, 38, 3], ['#121f21', 28, 43, 30, 15],
        ['#407a69', 30, 45, 26, 11], ['#8feecc', 34, 47, 18, 2],
        ['#182827', 10, 55, 20, 11], ['#182827', 56, 55, 20, 11],
      ])
    }),
  }
}
