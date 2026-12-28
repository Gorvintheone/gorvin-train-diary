const SIZE = 320

/** Crops to a square, shrinks and writes a new JPEG; the place and time stored in the original stay behind. */
export async function squareJpeg(file) {
  let image
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('Ezt a képet nem tudom megnyitni. Próbáld JPG vagy PNG képpel.')
  }
  const side = Math.min(image.width, image.height)
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const context = canvas.getContext('2d')
  context.fillStyle = '#121017'
  context.fillRect(0, 0, SIZE, SIZE)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE)
  image.close()
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85))
}
