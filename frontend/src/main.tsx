import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuthProvider } from './contexts/AuthProvider'
import { ThemeProvider } from './contexts/ThemeProvider'
import { I18nProvider } from './i18n/I18nProvider'
import { installErrorReporter } from './lib/errorReporter'
import './index.css'
import App from './App.tsx'
import { IntroSplash } from './components/IntroSplash'
import './styles/intro.css'

installErrorReporter()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <AuthProvider>
          <App />
          <IntroSplash />
        </AuthProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
)
