import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@xyflow/react/dist/style.css'
import 'uplot/dist/uPlot.min.css'
import App from './App'
import { useThemeStore } from './store/themeStore'
import './index.css'

document.documentElement.dataset.theme = useThemeStore.getState().theme

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('未找到 #root 挂载点')
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
