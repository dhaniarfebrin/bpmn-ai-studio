// Must stay first: it configures zod before any module builds a schema (see zodConfig.ts).
import './lib/zodConfig'
import { createRoot } from 'react-dom/client'
import './index.css'
import './styles/assistant.css'
import './styles/bpmn-chrome.css'
import './styles/motion.css'
import './styles/notices.css'
import { startApp } from './startApp'
import { parseRoute } from './lib/route'
import { isLocalBuild, loadChatgptStatus } from './lib/chatgpt/status'

const root = createRoot(document.getElementById('root')!)
const route = parseRoute(window.location.pathname)
const sharedToken = route.kind === 'shared' ? route.token : null

if (sharedToken) {
  // A share link opens a read-only page: no app state, no sync, nothing written to storage.
  void import('./mountShared').then(({ mountShared }) => mountShared(root, sharedToken))
} else if (isLocalBuild()) {
  // The store reads the ChatGPT sign-in state as it loads. The state needs OpenAI, so on a slow network
  // the app starts without it after two seconds and mountApp applies it when it arrives.
  const slow = new Promise((resolve) => setTimeout(resolve, 2000))
  void Promise.race([loadChatgptStatus(), slow]).then(() => startApp(root))
} else {
  startApp(root)
}
