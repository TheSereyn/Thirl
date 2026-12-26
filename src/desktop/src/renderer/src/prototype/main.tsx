// PROTOTYPE. Without StrictMode, which would open every connection twice.
import './pretendHost'
import '../styles/app.css'

import { createRoot } from 'react-dom/client'
import { loadFonts } from '../styles/fonts'
import { PrototypeApp } from './PrototypeApp'

const page = createRoot(document.getElementById('root')!)
void loadFonts().then(() => page.render(<PrototypeApp />))
