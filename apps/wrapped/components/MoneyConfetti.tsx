'use client'

import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

const between = (min: number, max: number) => min + Math.random() * (max - min)
const circle = 2 * Math.PI

function launchBill(index: number) {
  const side = index % 2 === 0 ? 1 : -1
  const depth = Math.random()
  return {
    side,
    depth,
    delay: 0.23 * Math.random() ** 2,
    height: between(0.43, 0.84),
    reach: between(0.23, 0.61),
    drag: between(3.2, 5.6),
    sink: between(0.18, 0.27),
    drift: between(-0.095, 0.095),
    phase: between(0, circle),
    flutter: between(3.5, 6.8),
    swing: between(0.026, 0.065),
    spin: between(-6.5, 6.5),
    length: 10 + 15 * depth,
    hue: between(137, 160)
  }
}

type TBill = ReturnType<typeof launchBill>

function drawBill(ctx: CanvasRenderingContext2D, bill: TBill, time: number, width: number, height: number) {
  // Upward momentum decays into a steady paper-like sink. Both velocities are continuous at the crest.
  const momentum = Math.exp(-bill.drag * time)
  const spread = 1 - momentum
  const altitude = bill.height * spread - bill.sink * time
  const phase = bill.phase + bill.flutter * time
  const sway = Math.sin(phase) - Math.sin(bill.phase)
  const wind = Math.min(width, 1050) * (bill.swing * sway * (0.26 + 0.74 * spread) + bill.drift * time)
  const travel = bill.reach * width * spread
  const x = (bill.side === 1 ? 0 : width) + bill.side * travel + wind
  const y = height * (1 - altitude) + 4 + (Math.cos(phase * 2) - Math.cos(bill.phase * 2)) * 3 * spread
  const crest = Math.log((bill.height * bill.drag) / bill.sink) / bill.drag
  const fade = Math.max(0, (time - crest) / (bill.height / bill.sink))
  if (fade >= 1 || (time > crest && y > height + bill.length)) return false
  if (x < -bill.length || x > width + bill.length) return true

  // A spinning bill settles into a rocking motion; its broad face catches the light on each turn.
  const bank = -bill.side * 0.75 * momentum + bill.spin * spread * 0.33 + 0.6 * Math.cos(phase)
  const roll = bill.phase + bill.spin * spread + 1.75 * Math.sin(phase)
  const face = Math.cos(roll)
  const bend = Math.sin(roll) * 0.105
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(bank)
  ctx.scale(bill.length, bill.length)
  ctx.globalAlpha = (0.8 + bill.depth * 0.2) * (1 - fade * fade * (3 - 2 * fade))
  const halfHeight = 0.23 * Math.max(0.09, Math.abs(face))
  ctx.beginPath()
  ctx.moveTo(-0.5, -halfHeight)
  ctx.quadraticCurveTo(0, bend - halfHeight, 0.5, -halfHeight)
  ctx.lineTo(0.5, halfHeight)
  ctx.quadraticCurveTo(0, bend + halfHeight, -0.5, halfHeight)
  ctx.closePath()
  ctx.fillStyle = `hsl(${bill.hue} 46% ${67 + face * 12}%)`
  ctx.fill()
  ctx.strokeStyle = `hsl(${bill.hue} 43% 38%)`
  ctx.lineWidth = 0.029
  ctx.stroke()
  if (Math.abs(face) > 0.26) {
    ctx.translate(0, bend * 0.5)
    ctx.scale(1, face)
    ctx.beginPath()
    ctx.ellipse(0, 0, 0.15, 0.165, 0, 0, circle)
    ctx.moveTo(-0.41, -0.1)
    ctx.lineTo(-0.31, -0.1)
    ctx.moveTo(0.31, 0.1)
    ctx.lineTo(0.41, 0.1)
    ctx.stroke()
    ctx.fillStyle = ctx.strokeStyle
    ctx.font = 'bold 0.26px monospace'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('$', 0, 0)
  }
  ctx.restore()
  return true
}

export function MoneyConfetti({ onComplete }: { onComplete: (playing: false) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  // The canvas owns a single animation frame loop for the lifetime of this burst.
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio, 2)
      canvas.width = Math.round(canvas.clientWidth * ratio)
      canvas.height = Math.round(canvas.clientHeight * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    const count = Math.round(Math.min(96, Math.max(48, canvas.clientWidth / 12)))
    const bills = Array.from({ length: count }, (_, i) => launchBill(i)).sort((a, b) => a.depth - b.depth)
    const start = performance.now()
    const frame = { id: 0 }
    const render = (now: number) => {
      const elapsed = (now - start) / 1000
      const width = canvas.clientWidth
      const height = canvas.clientHeight
      ctx.clearRect(0, 0, width, height)
      const active = bills.reduce((playing, bill) => {
        const age = elapsed - bill.delay
        return age < 0 || drawBill(ctx, bill, age, width, height) || playing
      }, false)
      if (active) frame.id = requestAnimationFrame(render)
      else onComplete(false)
    }
    frame.id = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(frame.id)
      observer.disconnect()
    }
  }, [onComplete])
  return createPortal(<canvas ref={ref} className="vault-earnings-confetti" inert />, document.body)
}
