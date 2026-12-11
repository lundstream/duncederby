// The sign-in page for the statistics: a plain form that posts the admin token (never in a URL).
import '../profile/style.ts'
import './stats.css'
import { initTheme } from '../profile/theme.ts'

initTheme()

const error = document.getElementById('error') as HTMLElement
const q = new URLSearchParams(location.search)
const msg = q.has('denied')
  ? 'That admin token is not right.'
  : q.has('wait')
    ? 'Too many wrong tokens. Wait a minute and try again.'
    : q.has('off')
      ? 'The statistics are locked on this server: ADMIN_TOKEN is not set.'
      : ''
error.textContent = msg
error.hidden = msg === ''
// The message is shown once; the address goes back to plain /stats.
if (location.search) history.replaceState(null, '', location.pathname)
