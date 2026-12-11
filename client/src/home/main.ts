// The home page: the wordmark and the way to host a game.
import '../profile/style.ts'
import './home.css'
import { mountSprite } from '../profile/sprite-view.ts'
import { initTheme } from '../profile/theme.ts'

initTheme()
mountSprite(document.getElementById('logo') as HTMLElement, 'logo-wordmark', { mode: { kind: 'fixed', cssScale: 3 }, label: 'Dunce Derby' })
