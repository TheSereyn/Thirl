/** When keys were pressed, and when a terminal next drew something. Lives in the page. */
interface Probe {
  pressedAt: number | undefined
  /** From each key press to the drawing that followed it, in milliseconds. */
  delays: number[]
  /** When Ctrl+C was pressed, in milliseconds since 1970. */
  interrupts: number[]
  /** When Ctrl+Tab was last pressed. */
  switchedAt: number
  /**
   * From each Ctrl+Tab to the last frame that changed the terminal of the other tab, in milliseconds. The
   * first such frame can hold no more than its cursor.
   */
  switches: number[]
  /** How often a terminal that shows was drawn. */
  drawings: number
}
declare global {
  interface Window {
    probe: Probe
  }
}

/** Runs in the page before the interface does. Notices keys, and what xterm.js draws. */
export function installProbe(): void {
  const probe: Probe = {
    pressedAt: undefined,
    delays: [],
    interrupts: [],
    switchedAt: 0,
    switches: [],
    drawings: 0
  }
  window.probe = probe
  addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey && event.key === 'Tab') {
        probe.switchedAt = event.timeStamp
        probe.switches.push(Infinity)
      } else if (event.ctrlKey && event.key === 'c') {
        probe.interrupts.push(performance.timeOrigin + event.timeStamp)
      } else if (event.key.length === 1) {
        probe.pressedAt = event.timeStamp
      }
    },
    { capture: true }
  )
  const onDrawn = (): void => {
    if (probe.pressedAt !== undefined) {
      probe.delays.push(performance.now() - probe.pressedAt)
      probe.pressedAt = undefined
    }
    probe.drawings++
    if (probe.switches.length === 0) return
    const { switchedAt } = probe
    // A message that is sent while a frame is made arrives once that frame is done.
    requestAnimationFrame(() => {
      const { port1, port2 } = new MessageChannel()
      port1.onmessage = () => {
        if (switchedAt === probe.switchedAt) {
          probe.switches[probe.switches.length - 1] = performance.now() - switchedAt
        }
      }
      port2.postMessage(null)
    })
  }
  // With a graphics card.
  const draw = WebGL2RenderingContext.prototype.drawElementsInstanced
  WebGL2RenderingContext.prototype.drawElementsInstanced = function (...values) {
    draw.apply(this, values)
    onDrawn()
  }
  // Without one.
  addEventListener('DOMContentLoaded', () => {
    new MutationObserver((changes) => {
      const inRows = ({ target }: MutationRecord): boolean =>
        target instanceof Element &&
        target.closest('.xterm-rows') !== null &&
        // xterm.js also changes the rows of a terminal that scrolls in a hidden tab. Nobody sees those.
        target.closest('[hidden]') === null
      if (changes.some(inRows)) onDrawn()
    }).observe(document.body, { childList: true, subtree: true })
  })
}
