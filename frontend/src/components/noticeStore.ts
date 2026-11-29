// A one-off message for the next screen, kept in sessionStorage so it survives redirects.
const KEY = 'auction.notice'

/** Leave a one-off message for the next screen (for example "Profile created"). */
export function setFlashNotice(text: string): void {
  try {
    sessionStorage.setItem(KEY, text)
  } catch {
    // Private mode or storage blocked: the message is a nicety, so skip it.
  }
}

export function readNotice(): string | null {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function clearNotice(): void {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // ignore
  }
}
