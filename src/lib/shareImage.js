import brand from '../../brand.json'
import { MARK } from './mark'

const WIDTH = 1080
const HEIGHT = 1350
const EDGE = 72
const SPLIT = 660
const COLUMN = 640 // where the second column starts
const INK = '#08070b', VIOLET = '#8b3dff', LILAC = '#c6a4ff', CHALK = '#f4f1f9', DUST = '#a79fb6'
const font = (weight, width, size) => `${weight} ${width} ${size}px "Archivo Variable", system-ui, sans-serif`

function drawMark(ctx, x, y, height) {
  const scale = height / MARK.height
  ctx.save()
  ctx.translate(x - MARK.x * scale, y - MARK.y * scale)
  ctx.scale(scale, scale)
  for (const { d, width, round } of MARK.shapes) {
    const path = new Path2D(d)
    if (!width) { ctx.fill(path); continue }
    ctx.lineWidth = width
    ctx.lineCap = round ? 'round' : 'butt'
    ctx.lineJoin = round ? 'round' : 'miter'
    ctx.stroke(path)
  }
  ctx.restore()
  return MARK.width * scale
}

/**
 * A picture of the summary, made on the phone itself. Only counts, distance and time:
 * no name, and nothing about how the client feels.
 */
export async function drawShareImage(canvas, { caption, count, figures, kinds }) {
  await Promise.all([font(900, 'expanded', 40), font(700, 'condensed', 40), font(600, 'normal', 40)].map((face) => document.fonts.load(face)))
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  const text = (value, x, y, color, face) => { ctx.fillStyle = color; ctx.font = face; ctx.fillText(value, x, y) }
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.fillStyle = VIOLET
  ctx.fillRect(0, 0, WIDTH, SPLIT)

  ctx.fillStyle = ctx.strokeStyle = INK
  const markWidth = drawMark(ctx, EDGE, 96, 114)
  text(brand.shortName, EDGE + markWidth + 36, 178, INK, font(900, 'expanded', 88))
  text(`${count} edzés`, EDGE, 498, INK, font(700, 'condensed', 190))
  text(caption, EDGE, 580, INK, font(600, 'normal', 40))

  figures.forEach(({ value, label }, i) => {
    text(value, i ? COLUMN : EDGE, 850, LILAC, font(700, 'condensed', 146))
    text(label, i ? COLUMN : EDGE, 916, DUST, font(500, 'normal', 38))
  })
  // Two columns, so that all six kinds fit; without distance and time they move up
  const top = figures.length ? 1000 : 780
  kinds.forEach((kind, i) => text(kind, i % 2 ? COLUMN - 60 : EDGE, top + Math.floor(i / 2) * 54, CHALK, font(600, 'normal', 36)))

  text(brand.motto.join(' '), EDGE, 1220, CHALK, font(800, 'normal', 44))
  text(window.location.hostname, EDGE, 1276, DUST, font(500, 'normal', 34))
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
