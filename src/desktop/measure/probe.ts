/** When keys were pressed, and when a terminal next drew something. Lives in the page. */
interface Probe {
  pressedAt: number | undefined
  /** From each key press to the drawing that followed it, in milliseconds. */
  delays: number[]
  /** When Ctrl+C was pressed, in milliseconds since 1970. */
  interrupts: number[]
  /** When Ctrl+Tab was pressed, until the tab that it shows is drawn. */
  switchedAt: number | undefined
  /** From each Ctrl+Tab to the frame with the terminal of the other tab, in milliseconds. */
  switches: number[]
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
    switchedAt: undefined,
    switches: []
  }
  window.probe = probe
  addEventListener(
    'keydown',
    (event) => {
      if (event.ctrlKey && event.key === 'Tab') {
        probe.switchedAt = event.timeStamp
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
    if (probe.switchedAt !== undefined) {
      const { switchedAt } = probe
      probe.switchedAt = undefined
      // A message that is sent while a frame is made arrives once that frame is done.
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => probe.switches.push(performance.now() - switchedAt)
        port2.postMessage(null)
      })
    }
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
