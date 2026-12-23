import './styles/app.css'

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { loadFonts } from './styles/fonts'

const root = document.getElementById('root')
if (!root) throw new Error('The page has no root element')

const page = createRoot(root)
void loadFonts().then(() =>
  page.render(
    <StrictMode>
      <App />
    </StrictMode>
  )
)
