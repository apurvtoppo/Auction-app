import { useBackground } from '../hooks/useBackground'

/**
 * The admin's background picture, fixed behind a screen. It is drawn faint over the screen's
 * own colour (`strength` is its opacity), so text and panels keep their contrast in every theme.
 */
export function Backdrop({ strength }: { strength: number }) {
  const background = useBackground()
  if (!background) return null
  return (
    <div
      aria-hidden
      data-testid="app-backdrop"
      className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center"
      style={{ backgroundImage: `url("${encodeURI(background.url)}")`, opacity: strength }}
    />
  )
}
