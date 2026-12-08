import * as React from "react"

const MOBILE_BREAKPOINT = 768

/**
 * Phone vs computer at the `md` line (768px). Returns `undefined` until the
 * first matchMedia read so callers can avoid mounting the wrong tree (and
 * flashing desktop chrome on a phone).
 *
 * Prefer `isMobile === true` / `isMobile === false` over truthiness — `undefined`
 * must not be treated as desktop.
 */
export function useIsMobile(): boolean | undefined {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined)

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    const onChange = () => {
      setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    }
    mql.addEventListener("change", onChange)
    setIsMobile(window.innerWidth < MOBILE_BREAKPOINT)
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return isMobile
}
