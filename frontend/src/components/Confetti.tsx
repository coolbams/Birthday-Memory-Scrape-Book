import { useEffect, useRef } from 'react'

interface ConfettiProps {
  enabled: boolean
  onBurst?: () => void
}

type ParticleShape = 'rect' | 'circle' | 'diamond'

interface BurstParticle {
  x: number
  y: number
  vx: number
  vy: number
  floatVx: number
  floatVy: number
  w: number
  h: number
  angle: number
  spin: number
  flip: number
  flipSpeed: number
  swayPhase: number
  color: string
  shape: ParticleShape
  burstSpeed: number
  burstAngle: number
}

interface AmbientParticle {
  x: number
  y: number
  baseVx: number
  baseVy: number
  pushVx: number
  pushVy: number
  w: number
  h: number
  angle: number
  baseSpin: number
  spinBoost: number
  flip: number
  flipSpeed: number
  swayPhase: number
  swayAmp: number
  opacity: number
  color: string
  shape: ParticleShape
}

interface StaticFleck {
  left: string
  top: string
  width: number
  height: number
  color: string
  opacity: number
  rot: string
  shape: ParticleShape
}

const CONFETTI_COLORS = ['#C8A97E', '#A78361', '#76543D', '#FFFCF7', '#493226']

const STATIC_FLECKS: StaticFleck[] = [
  { left: '5%', top: '14%', width: 10, height: 4, color: '#C8A97E', opacity: 0.62, rot: '24deg', shape: 'rect' },
  { left: '11%', top: '7%', width: 7, height: 7, color: '#A78361', opacity: 0.52, rot: '0deg', shape: 'circle' },
  { left: '24%', top: '11%', width: 11, height: 4, color: '#76543D', opacity: 0.42, rot: '-32deg', shape: 'rect' },
  { left: '42%', top: '8%', width: 7, height: 7, color: '#C8A97E', opacity: 0.5, rot: '45deg', shape: 'diamond' },
  { left: '66%', top: '10%', width: 10, height: 4, color: '#A78361', opacity: 0.52, rot: '-20deg', shape: 'rect' },
  { left: '84%', top: '9%', width: 6, height: 6, color: '#FFFCF7', opacity: 0.78, rot: '0deg', shape: 'circle' },
  { left: '93%', top: '17%', width: 8, height: 8, color: '#C8A97E', opacity: 0.58, rot: '45deg', shape: 'diamond' },
  { left: '4%', top: '46%', width: 11, height: 4, color: '#C8A97E', opacity: 0.54, rot: '-18deg', shape: 'rect' },
  { left: '95%', top: '52%', width: 10, height: 4, color: '#A78361', opacity: 0.48, rot: '34deg', shape: 'rect' },
  { left: '7%', top: '72%', width: 7, height: 7, color: '#493226', opacity: 0.42, rot: '45deg', shape: 'diamond' },
  { left: '8%', top: '86%', width: 8, height: 8, color: '#C8A97E', opacity: 0.58, rot: '0deg', shape: 'circle' },
  { left: '34%', top: '89%', width: 9, height: 4, color: '#A78361', opacity: 0.45, rot: '18deg', shape: 'rect' },
  { left: '72%', top: '88%', width: 11, height: 4, color: '#76543D', opacity: 0.4, rot: '-28deg', shape: 'rect' },
  { left: '91%', top: '84%', width: 7, height: 7, color: '#FFFCF7', opacity: 0.8, rot: '0deg', shape: 'circle' },
]

const FLOAT_END_MS = 650
const GATHER_END_MS = 1350
const BURST_END_MS = 5400

const CURSOR_RADIUS = 105
const REPEL_STRENGTH = 0.24
const WAKE_STRENGTH = 0.035
const MAX_PUSH_SPEED = 1.9
const PUSH_DAMPING = 0.94

function pickShape(index: number): ParticleShape {
  if (index % 5 === 0) return 'circle'
  if (index % 5 === 2) return 'diamond'
  return 'rect'
}

function createBurstParticles(width: number, height: number, count: number): BurstParticle[] {
  const particles: BurstParticle[] = []
  for (let i = 0; i < count; i++) {
    const burstAngle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35
    particles.push({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: 0,
      vy: 0,
      floatVx: (Math.random() - 0.5) * 0.45,
      floatVy: (Math.random() - 0.5) * 0.35,
      w: 6 + Math.random() * 6,
      h: 3.5 + Math.random() * 4,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.14,
      flip: Math.random() * Math.PI * 2,
      flipSpeed: 0.08 + Math.random() * 0.1,
      swayPhase: Math.random() * Math.PI * 2,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      shape: pickShape(i),
      burstSpeed: 6 + Math.random() * 9.5,
      burstAngle,
    })
  }
  return particles
}

function createAmbientParticles(width: number, height: number, count: number): AmbientParticle[] {
  const particles: AmbientParticle[] = []
  for (let i = 0; i < count; i++) {
    const shape = pickShape(i)
    const size = shape === 'rect' ? 7 + Math.random() * 5 : 5 + Math.random() * 4
    particles.push({
      x: Math.random() * width,
      y: Math.random() * height,
      baseVx: (Math.random() - 0.5) * 0.22,
      baseVy: 0.16 + Math.random() * 0.28,
      pushVx: 0,
      pushVy: 0,
      w: size,
      h: shape === 'rect' ? 3 + Math.random() * 2.5 : size,
      angle: Math.random() * Math.PI * 2,
      baseSpin: (Math.random() - 0.5) * 0.025,
      spinBoost: 0,
      flip: Math.random() * Math.PI * 2,
      flipSpeed: 0.025 + Math.random() * 0.04,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 0.14 + Math.random() * 0.22,
      opacity: 0.38 + Math.random() * 0.34,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      shape,
    })
  }
  return particles
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  angle: number,
  flip: number,
  color: string,
  opacity: number,
  shape: ParticleShape
) {
  ctx.save()
  ctx.globalAlpha = opacity
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.scale(Math.max(0.24, Math.abs(Math.cos(flip))), 1)
  ctx.fillStyle = color

  if (shape === 'circle') {
    ctx.beginPath()
    ctx.arc(0, 0, w * 0.42, 0, Math.PI * 2)
    ctx.fill()
  } else if (shape === 'diamond') {
    ctx.rotate(Math.PI / 4)
    const side = w * 0.72
    ctx.fillRect(-side / 2, -side / 2, side, side)
  } else {
    ctx.fillRect(-w / 2, -h / 2, w, h)
  }

  ctx.restore()
}

export function Confetti({ enabled, onBurst }: ConfettiProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const onBurstRef = useRef(onBurst)

  useEffect(() => {
    onBurstRef.current = onBurst
  }, [onBurst])

  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    if (!enabled || prefersReduced) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      return
    }

    let width = container.clientWidth || window.innerWidth
    let height = container.clientHeight || window.innerHeight

    const syncCanvasSize = () => {
      const nextWidth = container.clientWidth || window.innerWidth
      const nextHeight = container.clientHeight || window.innerHeight
      width = nextWidth
      height = nextHeight
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    syncCanvasSize()
    const resizeObserver = new ResizeObserver(syncCanvasSize)
    resizeObserver.observe(container)

    const ambientCount = width >= 640 ? 36 : 22
    const ambientParticles = createAmbientParticles(width, height, ambientCount)
    const burstParticles = createBurstParticles(width, height, 64)

    const pointer = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      active: false,
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const rect = container.getBoundingClientRect()
      const localX = event.clientX - rect.left
      const localY = event.clientY - rect.top
      if (localX < -40 || localX > rect.width + 40 || localY < -40 || localY > rect.height + 40) {
        pointer.active = false
        return
      }
      if (pointer.active) {
        pointer.vx = Math.max(-18, Math.min(18, (localX - pointer.x) * 0.45 + pointer.vx * 0.55))
        pointer.vy = Math.max(-18, Math.min(18, (localY - pointer.y) * 0.45 + pointer.vy * 0.55))
      } else {
        pointer.vx = 0
        pointer.vy = 0
      }
      pointer.x = localX
      pointer.y = localY
      pointer.active = true
    }

    const handlePointerLeave = () => {
      pointer.active = false
      pointer.vx = 0
      pointer.vy = 0
    }

    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    window.addEventListener('pointerleave', handlePointerLeave)

    let rafId = 0
    let startTime: number | null = null
    let lastTime = 0
    let exploded = false
    let isPaused = document.hidden

    const handleVisibilityChange = () => {
      isPaused = document.hidden
      if (!isPaused) {
        lastTime = performance.now()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    const renderFrame = (now: number) => {
      if (isPaused) {
        rafId = window.requestAnimationFrame(renderFrame)
        return
      }

      if (startTime === null) {
        startTime = now
        lastTime = now
      }
      const elapsed = now - startTime
      const dt = Math.min((now - lastTime) / 16.667, 2.5)
      lastTime = now

      ctx.clearRect(0, 0, width, height)

      // 1. Update & draw continuous ambient floating confetti with gentle cursor parting
      const margin = 20
      for (const p of ambientParticles) {
        if (pointer.active) {
          const dx = p.x - pointer.x
          const dy = p.y - pointer.y
          const distSq = dx * dx + dy * dy
          if (distSq > 0.01 && distSq < CURSOR_RADIUS * CURSOR_RADIUS) {
            const dist = Math.sqrt(distSq)
            const falloff = Math.pow(1 - dist / CURSOR_RADIUS, 2)
            p.pushVx += (dx / dist) * REPEL_STRENGTH * falloff * dt + pointer.vx * WAKE_STRENGTH * falloff
            p.pushVy += (dy / dist) * REPEL_STRENGTH * falloff * dt + pointer.vy * WAKE_STRENGTH * falloff
            p.spinBoost += (pointer.vx * 0.0008 + 0.004) * falloff * dt
          }
        }

        const pushDamp = Math.pow(PUSH_DAMPING, dt)
        p.pushVx *= pushDamp
        p.pushVy *= pushDamp
        p.spinBoost *= pushDamp

        const pushSpeed = Math.hypot(p.pushVx, p.pushVy)
        if (pushSpeed > MAX_PUSH_SPEED) {
          const scale = MAX_PUSH_SPEED / pushSpeed
          p.pushVx *= scale
          p.pushVy *= scale
        }

        const sway = Math.sin(elapsed * 0.0018 + p.swayPhase) * p.swayAmp * dt
        p.x += (p.baseVx + p.pushVx) * dt + sway
        p.y += (p.baseVy + p.pushVy) * dt
        p.angle += (p.baseSpin + p.spinBoost) * dt
        p.flip += p.flipSpeed * dt

        if (p.y > height + margin) {
          p.y = -margin
          p.x = Math.random() * width
        } else if (p.y < -margin) {
          p.y = height + margin
        }
        if (p.x > width + margin) {
          p.x = -margin
        } else if (p.x < -margin) {
          p.x = width + margin
        }

        drawShape(ctx, p.x, p.y, p.w, p.h, p.angle, p.flip, p.color, p.opacity, p.shape)
      }

      // 2. Opening celebration burst choreography (0 -> 5.4s)
      if (elapsed < BURST_END_MS) {
        const centerX = width * 0.5
        const centerY = height * 0.44

        if (elapsed < FLOAT_END_MS) {
          for (const p of burstParticles) {
            p.x += p.floatVx * dt
            p.y += p.floatVy * dt
            p.angle += p.spin * 0.4 * dt
            p.flip += p.flipSpeed * 0.5 * dt
            drawShape(ctx, p.x, p.y, p.w, p.h, p.angle, p.flip, p.color, 0.72, p.shape)
          }
        } else if (elapsed < GATHER_END_MS) {
          const progress = (elapsed - FLOAT_END_MS) / (GATHER_END_MS - FLOAT_END_MS)
          const pull = (0.045 + progress * 0.14) * dt
          for (const p of burstParticles) {
            const dx = centerX - p.x
            const dy = centerY - p.y
            p.x += dx * pull - dy * 0.018 * dt
            p.y += dy * pull + dx * 0.018 * dt
            p.angle += p.spin * 1.4 * dt
            p.flip += p.flipSpeed * dt
            drawShape(ctx, p.x, p.y, p.w, p.h, p.angle, p.flip, p.color, 0.76, p.shape)
          }
        } else {
          if (!exploded) {
            exploded = true
            for (const p of burstParticles) {
              p.x = centerX + (Math.random() - 0.5) * 24
              p.y = centerY + (Math.random() - 0.5) * 24
              p.vx = Math.cos(p.burstAngle) * p.burstSpeed
              p.vy = Math.sin(p.burstAngle) * p.burstSpeed - 2.4
            }
            onBurstRef.current?.()
          }

          const fallElapsed = elapsed - GATHER_END_MS
          const fadeProgress = Math.max(0, (fallElapsed - 2500) / (BURST_END_MS - GATHER_END_MS - 2500))
          const alpha = Math.max(0, 1 - fadeProgress)

          for (const p of burstParticles) {
            if (pointer.active) {
              const dx = p.x - pointer.x
              const dy = p.y - pointer.y
              const distSq = dx * dx + dy * dy
              if (distSq > 0.01 && distSq < CURSOR_RADIUS * CURSOR_RADIUS) {
                const dist = Math.sqrt(distSq)
                const falloff = Math.pow(1 - dist / CURSOR_RADIUS, 2)
                p.vx += (dx / dist) * 0.2 * falloff * dt + pointer.vx * 0.025 * falloff
                p.vy += (dy / dist) * 0.2 * falloff * dt + pointer.vy * 0.025 * falloff
              }
            }

            p.vx *= Math.pow(0.982, dt)
            p.vy = p.vy * Math.pow(0.988, dt) + 0.14 * dt
            const sway = Math.sin(elapsed * 0.004 + p.swayPhase) * 0.35 * dt
            p.x += p.vx * dt + sway
            p.y += p.vy * dt
            p.angle += p.spin * dt
            p.flip += p.flipSpeed * dt

            if (alpha > 0.01) {
              drawShape(ctx, p.x, p.y, p.w, p.h, p.angle, p.flip, p.color, alpha * 0.85, p.shape)
            }
          }
        }
      }

      // Decay pointer impulse smoothly between pointermove events
      pointer.vx *= Math.pow(0.85, dt)
      pointer.vy *= Math.pow(0.85, dt)

      rafId = window.requestAnimationFrame(renderFrame)
    }

    rafId = window.requestAnimationFrame(renderFrame)

    return () => {
      window.cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('pointerleave', handlePointerLeave)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
  }, [enabled])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      {!enabled
        ? STATIC_FLECKS.map((fleck, idx) => (
            <span
              key={idx}
              className={`absolute block ${
                fleck.shape === 'circle' ? 'rounded-full' : 'rounded-[1px]'
              }`}
              style={{
                left: fleck.left,
                top: fleck.top,
                width: `${fleck.width}px`,
                height: `${fleck.height}px`,
                backgroundColor: fleck.color,
                opacity: fleck.opacity,
                transform: `rotate(${fleck.rot})`,
              }}
            />
          ))
        : null}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
    </div>
  )
}
