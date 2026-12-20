import { createPinia } from 'pinia'
import { createApp } from 'vue'
import '@fontsource-variable/archivo/standard.css'
import '@fontsource-variable/libre-baskerville/wght.css'
import App from './App.vue'
import { router } from './router'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'

createApp(App).use(createPinia()).use(router).mount('#app')
