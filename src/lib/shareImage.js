import brand from '../../brand.json'

const WIDTH = 1080
const HEIGHT = 1350
const EDGE = 80
const INK = '#08070b', VIOLET = '#8b3dff', LILAC = '#c6a4ff', CHALK = '#f4f1f9', DUST = '#a79fb6'
const font = (weight, width, size) => `${weight} ${width} ${size}px "Archivo Variable", system-ui, sans-serif`

/** Draws the name; a logo can take its place here. */
function drawBrand(ctx) {
  ctx.fillStyle = VIOLET
  ctx.font = font(900, 'expanded', 76)
  ctx.fillText(brand.shortName, EDGE, 150)
}

/**
 * A picture of the summary, made on the phone itself. Only counts, distance and time:
 * no name, and nothing about how the client feels.
 */
export async function drawShareImage(canvas, { title, period, count, figures, kinds }) {
  await Promise.all([font(900, 'expanded', 40), font(700, 'condensed', 40), font(600, 'normal', 40)].map((face) => document.fonts.load(face)))
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  drawBrand(ctx)

  ctx.font = font(600, 'normal', 40)
  ctx.fillStyle = CHALK
  ctx.fillText(title, EDGE, 270)
  ctx.fillStyle = DUST
  ctx.fillText(period, EDGE, 326)

  ctx.fillStyle = LILAC
  ctx.font = font(700, 'condensed', 430)
  ctx.fillText(count, EDGE - 12, 690)
  const { width } = ctx.measureText(count)
  ctx.fillStyle = CHALK
  ctx.font = font(900, 'expanded', 76)
  ctx.fillText('edzés', EDGE + width + 24, 690)

  figures.forEach(({ value, label }, i) => {
    const x = EDGE + i * 460
    ctx.fillStyle = CHALK
    ctx.font = font(700, 'condensed', 130)
    ctx.fillText(value, x, 860)
    ctx.fillStyle = DUST
    ctx.font = font(600, 'normal', 40)
    ctx.fillText(label, x, 916)
  })

  // Two columns, so that all six kinds fit
  ctx.font = font(600, 'normal', 38)
  kinds.forEach((text, i) => {
    ctx.fillStyle = CHALK
    ctx.fillText(text, EDGE + (i % 2) * 460, 1015 + Math.floor(i / 2) * 58)
  })

  ctx.fillStyle = VIOLET
  ctx.fillRect(EDGE, 1200, WIDTH - 2 * EDGE, 4)
  ctx.fillStyle = CHALK
  ctx.font = font(600, 'normal', 34)
  ctx.fillText(brand.motto.join(' '), EDGE, 1262)
}

export const toFile = (canvas, name) =>
  new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(new File([blob], name, { type: 'image/png' })) : reject(new Error('A kép nem készült el. Próbáld újra.'))), 'image/png'))

export function save(file) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}
