/** The player's photo, when the admin added one. Nothing at all otherwise. */
export function PlayerPhoto({
  player,
  className = 'h-24 w-24 rounded-2xl',
}: {
  player: { name: string; photo_url?: string | null }
  className?: string
}) {
  if (!player.photo_url) return null
  return <img src={player.photo_url} alt={`Photo of ${player.name}`} className={`shrink-0 bg-black/10 object-cover object-top ${className}`} />
}
