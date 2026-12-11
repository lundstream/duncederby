// The admin sign-in page, shown on /stats and /try without a session: a plain form that posts the
// admin token (never in a URL) and returns to the page it was shown on.
import '../profile/style.ts'
import './stats.css'
import { initTheme } from '../profile/theme.ts'

initTheme()

const error = document.getElementById('error') as HTMLElement
const next = document.getElementById('next') as HTMLInputElement
// The server only returns to its own admin pages, whatever this field says.
next.value = location.pathname === '/try' ? '/try' : '/stats'
const q = new URLSearchParams(location.search)
const msg = q.has('denied')
  ? 'That admin token is not right.'
  : q.has('wait')
    ? 'Too many wrong tokens. Wait a minute and try again.'
    : q.has('off')
      ? 'The admin pages are locked on this server: ADMIN_TOKEN is not set.'
      : ''
error.textContent = msg
error.hidden = msg === ''
// The message is shown once; the address goes back to the plain page.
if (location.search) history.replaceState(null, '', location.pathname)
