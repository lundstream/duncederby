/**
 * Copies text to the clipboard and says so on the button for a moment. The Clipboard API needs a
 * secure context (https or localhost); on a plain http address on the local network the old copy
 * command is used instead. Returns whether the text was copied.
 */
export async function copyText(text: string, button?: HTMLElement): Promise<boolean> {
  let ok = false
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      ok = true
    }
  } catch {
    ok = false
  }
  if (!ok) {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.className = 'visually-hidden'
    document.body.append(area)
    area.select()
    try {
      ok = document.execCommand('copy')
    } catch {
      ok = false
    }
    area.remove()
  }
  if (button) {
    const original = button.dataset.label ?? button.textContent ?? ''
    button.dataset.label = original
    button.textContent = ok ? 'Copied' : 'Copy failed: select the link and copy it'
    window.setTimeout(() => {
      button.textContent = original
    }, 2000)
  }
  return ok
}
