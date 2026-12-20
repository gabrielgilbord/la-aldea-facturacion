# Gestor de facturación

Aplicación web para crear, organizar y descargar facturas con albaranes. Vue 3, TypeScript y Vite. Funciona en tu ordenador, sin cuentas ni servidores externos.

## Abrirla

Haz doble clic en **`Abrir facturacion.cmd`**. La primera vez instala lo necesario y tarda un poco más. Necesita [Node.js](https://nodejs.org) 22.12 o posterior.

Desde una terminal:

```
npm install
npm run start
```

La dirección es siempre `http://localhost:5180`. **No cambies el puerto ni de navegador**: cada combinación guarda sus datos por separado.

## Puesta en marcha

1. **Ajustes → Tus datos**: nombre, NIF, dirección, logotipo y textos del pie.
2. **Ajustes → Numeración**: el número con el que quieres empezar (por ejemplo, 521), el prefijo y las cifras.
3. **Ajustes → Impuesto habitual**: la aplicación no lo decide por ti. Hasta que elijas, no deja finalizar.
4. **Clientes**: créalos aquí o sobre la marcha al facturar. Uno puede ser el predeterminado.

Si prefieres mirar antes, en la pantalla inicial hay un botón para cargar datos ficticios, que luego se borran de una vez.

## Hacer facturas

1. Elige el cliente. Dirección, condiciones, concepto y centro se rellenan solos.
2. Escribe la referencia del albarán, `Intro`, el importe, `Intro`. La palabra ALBARÁN la pone el documento.
3. **Guardar y crear otra** deja el cliente y la fecha puestos y propone el número siguiente.
4. Al terminar, en **Facturas** selecciona los borradores y pulsa **Finalizar**; después, **Descargar seleccionadas** genera un ZIP.

| Tecla | Acción |
| --- | --- |
| `Intro` | Siguiente campo; en el último importe, albarán nuevo |
| `Alt` + `↑` / `↓` | Mover el albarán |
| `Ctrl` + `S` | Guardar borrador sin salir |
| Pegar | Varias filas copiadas de Excel (referencia e importe) |
| `Mayús` + clic | Seleccionar un tramo del listado |

Los importes admiten `152,40`, `152.40` y `1.234,56`. Ojo: `1.234` son mil doscientos treinta y cuatro euros.

## Importar albaranes de gasolineras (DISA y Shell)

En **Albaranes** conviertes fotos o PDF de albaranes en borradores de factura: uno por estación y mes.

1. Elige el cliente de cada marca y la serie (por defecto **Gasolineras**, prefijo `G-`). El impuesto es el de **Ajustes → Impuesto**.
2. Arrastra o elige los archivos: JPG, PNG, HEIC o PDF, varios a la vez. Cada página de un PDF cuenta como un albarán.
3. Revisa lo leído. Lo dudoso o vacío sale en **rojo**; corrígelo mirando la imagen (clic para verla grande). Se avisa de imágenes repetidas, del mismo número en la misma estación y de sumas que no cuadran (litros × precio, líneas, base + impuestos, total).
4. **Crear borradores**: cada albarán es una línea «ALBARÁN nº | total» bajo el centro con el nombre de la estación en mayúsculas («TAMARACEITE» para DISA, «SHELL GÁLDAR» para Shell). Si ya hay un borrador de esa estación y mes, se añaden a él.
5. Descarga los PDF (ZIP) y el resumen en CSV (se abre en Excel). Finaliza las facturas en **Facturas**, como siempre.

**La lectura se hace en tu equipo** con OCR (Tesseract), sin enviar las imágenes a ningún sitio. Si el PDF trae texto, se usa ese texto. Las imágenes se guardan en la base del navegador junto al albarán, pero **no entran en la copia de seguridad**.

## Cómo se comporta

**Borrador y finalizada.** Un borrador se edita y se elimina; su PDF lleva la palabra BORRADOR. Al finalizar, la factura queda bloqueada con una copia de los datos del emisor y del cliente, de modo que cambiarlos después no la altera.

**Corregir una finalizada.** «Rectificar…» crea un borrador nuevo en la serie de rectificativas, que cita la original y su motivo. Puede anularla (importes en negativo) o copiarla para corregir datos.

**Numeración.** Se propone el primer número libre desde el inicial. El número se reserva al guardar el borrador y se libera si lo eliminas. `520` y `0520` cuentan como el mismo. Para reiniciar cada año, pon un prefijo como `2027-` y el inicial en 1.

**Cálculos.** Todo se suma en céntimos enteros. Los porcentajes se redondean al céntimo. El impuesto se aplica al subtotal y, si lo marcas, también a manipulación y envío. Los ajustes porcentuales se calculan sobre el subtotal.

**Vista previa.** Es el propio PDF que se descarga, dibujado en pantalla.

## Copias de seguridad

Los datos viven en IndexedDB, dentro de este navegador y de este dispositivo. Se pierden si borras los datos de navegación, usas el modo privado o se estropea el equipo.

En **Ajustes → Copia de seguridad** descargas un archivo con todo. Guárdalo fuera del ordenador y en un lugar privado, porque contiene datos fiscales sin cifrar. Restaurar **sustituye** lo que haya; si el archivo está dañado, no se cambia nada.

## Limitaciones

- Un solo dispositivo y una sola persona. No hay sincronización, usuarios ni contraseña: quien abra este navegador ve las facturas.
- El bloqueo de las finalizadas evita errores, no es un registro inalterable.
- **No garantiza el cumplimiento de la normativa fiscal o de facturación.** Antes de usarla como sistema oficial, valida con tu asesoría el formato, los impuestos, la numeración, las rectificativas y las obligaciones sobre programas de facturación.
- No envía correos ni registra cobros.

Para usarla desde varios equipos haría falta un servidor con autenticación. El cambio se concentraría en `src/data/repository.ts`, único módulo que habla con la base de datos.

## Para desarrollar

```
npm run dev         servidor de desarrollo
npm test            pruebas de cálculo, numeración, datos y PDF
npm run test:e2e    recorrido completo en Edge, con descargas reales
npm run build       comprobación de tipos y compilación en dist/
npm run ocr         copia a public/ocr los archivos del OCR (lo hacen solos dev y build)
```

En Linux, las pruebas de navegador pueden usar otro Chromium: `E2E_EXECUTABLE=/ruta/a/chromium npm run test:e2e`. Las fotos de prueba de `tests/fixtures/albaranes` son ficticias y se regeneran con `node tests/fixtures/generar-albaranes.mjs`.

Tras cambiar el código, ejecuta `npm run build`: el acceso directo abre lo compilado en `dist/`.

| Carpeta | Contenido |
| --- | --- |
| `src/domain` | Reglas sin interfaz: dinero, totales, numeración, albaranes, períodos, validación; `receipts/` lectura, revisión y agrupación de albaranes de gasolinera |
| `src/import` | Lectura de archivos importados: OCR, texto de PDF, HEIC |
| `src/data` | IndexedDB, copias de seguridad y datos de prueba |
| `src/documents` | PDF: `model` (textos), `layout` (maquetación), `render` (jsPDF), ZIP y logotipo |
| `src/stores` | Estado compartido con Pinia |
| `src/composables` | Lógica de pantalla: editor, documentos, acciones |
| `src/components`, `src/views` | Interfaz |
| `src/styles/tokens.css` | Colores, letra, espacios y tiempos |

Decisiones de diseño en [docs/DISENO.md](docs/DISENO.md).

**PDF.** jsPDF con maquetación propia: controla al milímetro celdas combinadas, saltos de página y repetición de cabeceras, incrusta la fuente y deja el texto seleccionable.
