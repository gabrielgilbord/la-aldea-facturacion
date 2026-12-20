import { createRouter, createWebHashHistory } from 'vue-router'

/** Rutas con `#`: la carpeta compilada funciona en cualquier servidor sin configurarlo. */
export const router = createRouter({
  history: createWebHashHistory(),
  scrollBehavior: (to, from, saved) => saved ?? (to.path === from.path ? undefined : { top: 0 }),
  routes: [
    { path: '/', name: 'home', component: () => import('./views/HomeView.vue'), meta: { title: 'Inicio' } },
    { path: '/facturas/:year(\\d{4})?/:month(\\d{1,2})?', name: 'invoices', component: () => import('./views/InvoicesView.vue'), meta: { title: 'Facturas' } },
    { path: '/factura/nueva', name: 'invoice-new', component: () => import('./views/InvoiceEditorView.vue'), meta: { title: 'Nueva factura' } },
    { path: '/factura/:id/editar', name: 'invoice-edit', component: () => import('./views/InvoiceEditorView.vue'), meta: { title: 'Editar borrador' } },
    { path: '/factura/:id', name: 'invoice', component: () => import('./views/InvoiceDetailView.vue'), meta: { title: 'Factura' } },
    { path: '/importar', name: 'import', component: () => import('./views/ImportView.vue'), meta: { title: 'Importar albaranes' } },
    { path: '/clientes', name: 'clients', component: () => import('./views/ClientsView.vue'), meta: { title: 'Clientes' } },
    { path: '/clientes/:id', name: 'client', component: () => import('./views/ClientDetailView.vue'), meta: { title: 'Cliente' } },
    { path: '/ajustes', name: 'settings', component: () => import('./views/SettingsView.vue'), meta: { title: 'Ajustes' } },
    { path: '/ayuda', name: 'help', component: () => import('./views/HelpView.vue'), meta: { title: 'Ayuda' } },
    { path: '/:rest(.*)*', redirect: { name: 'home' } },
  ],
})
router.afterEach((to) => { document.title = `${String(to.meta.title)} | M La Aldea` })
