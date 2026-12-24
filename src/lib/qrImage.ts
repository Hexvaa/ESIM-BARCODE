import jsQR from 'jsqr'

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak bisa dibuka')) }
    img.src = url
  })
}

// Try several scales and a white border; screenshots and photos decode differently.
function scan(img: HTMLImageElement): string | null {
  const scales = [1, 0.5, 0.75, 1.5, 0.3]
  for (const s of scales) {
    const longest = Math.max(img.width, img.height) * s
    const k = longest > 2200 ? 2200 / longest : s
    const w = Math.max(40, Math.round(img.width * k))
    const h = Math.max(40, Math.round(img.height * k))
    const pad = Math.round(Math.min(w, h) * 0.08)
    const canvas = document.createElement('canvas')
    canvas.width = w + pad * 2
    canvas.height = h + pad * 2
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, pad, pad, w, h)
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const code = jsQR(data.data, data.width, data.height, { inversionAttempts: 'attemptBoth' })
    if (code?.data) return code.data
  }
  return null
}

/** Returns the raw text encoded in the first QR code found in the image, or null. */
export async function readQrFromFile(file: File): Promise<string | null> {
  const img = await loadImage(file)
  return scan(img)
}
