# Propuesta de diseño

## 1. Dirección visual
El punto de partida es la placa del logotipo de M La Aldea: amarillo, contorno negro fino y letra clásica.

- **Amarillo = la casa y lo pendiente.** Barra lateral, resumen del mes, borradores y selección.
- **Negro = acción.** Botones principales, foco y contornos.
- **Blanco = documento.** La hoja A4 y las superficies de trabajo.

Sin gradientes ni iconos decorativos. La primera versión (talonario verde y amarillo) se descartó porque no se reconocía la marca.

## 2. Paleta
| Nombre | HEX | Uso |
| --- | --- | --- |
| Amarillo placa | `#F5DD00` | Marca, borradores, barras de los gráficos (fondo suave `#FFFBDC`) |
| Negro | `#17150F` | Texto, acción principal, contornos |
| Harina | `#F6F5F1` | Fondo |
| Papel | `#FFFFFF` | Superficies de trabajo |
| Miga | `#5F5B4E` | Texto secundario |
| Rojo corrección | `#B42318` | Errores y acciones destructivas |

## 3. Tipografía
- **Títulos: Libre Baskerville**, de la misma familia clásica que la letra del logotipo.
- **Interfaz: Archivo** (variable, con eje de anchura). Ancha para números de factura y totales, normal para el texto. Cifras tabulares en toda columna numérica.
- **Documento: Arimo**, métricamente equivalente a la Arial de la factura de referencia, incrustada en el PDF.
- Escala: 12 / 13 / 15 / 18 / 24 / 28 / 36 px. Pesos 400, 550 y 700.

## 4. Espaciado
Base de 4 px: 4, 8, 12, 16, 24, 32, 48. Controles de 40 px (44 px en táctil). Radio de 6 px en controles y 12 px en paneles y diálogos; la hoja A4 no lleva radio.

## 5. Navegación
Lateral fija con cinco destinos (Inicio, Facturas, Clientes, Ajustes, Ayuda), el botón «Nueva factura» y el archivo por años y meses, generado a partir de las fechas de emisión. En móvil pasa a barra inferior y el archivo se elige dentro de Facturas.

```
┌──────────┬───────────────────────┬──────────────────┐
│ + Nueva  │ 0521        Borrador  │  ┌────────────┐  │
│ Inicio   │ Cliente               │  │            │  │
│ Facturas │ ┌ amarillo ─────────┐ │  │  PDF real  │  │
│ Clientes │ │ ALBARÁN | importe │ │  │    (A4)    │  │
│ 2026     │ └───────────────────┘ │  │            │  │
│  Agosto  │ Subtotal … Total      │  └────────────┘  │
│ Ajustes  │ [Guardar]  [Finalizar]│                  │
└──────────┴───────────────────────┴──────────────────┘
```

### Contenido de cada pantalla
- **Inicio:** facturado del mes junto al mes anterior, borradores, próximo número, puesta a punto, gráfico del año, clientes y últimas facturas.
- **Facturas:** resumen de lo que se ve, que cambia con los filtros.
- **Clientes:** importe del año y actividad; en la ficha, resumen y reparto por centros si hay varios.
- **Ayuda:** pasos, atajos, estados y dudas habituales.

Los importes facturados solo suman facturas finalizadas.

## 6. Tablas
Importes a la derecha con cifras tabulares, número de factura en negrita, separadores finos solo horizontales. Orden en la cabecera, selección en la primera columna. En móvil cada fila se recompone en dos líneas sin perder datos.

## 7. Formularios
Etiqueta visible siempre encima. Lo que se recupera solo se muestra como texto, no como campo. Los importes se escriben como se quiera (`152,40`, `152.40`, `1.234,50`) y se normalizan al salir. Los errores aparecen junto al campo y el foco va al primero.

## 8. Estados y notificaciones
Borrador: etiqueta amarilla. Finalizada: etiqueta blanca con borde negro. Rectificada: etiqueta gris. Siempre con texto, nunca solo color. Los avisos salen abajo, son breves y ofrecen «Deshacer» cuando procede. Finalizar, restaurar y borrar piden confirmación.

## 9. Escritorio y móvil
Desde 1180 px, formulario a la izquierda y PDF a la derecha. Por debajo, el PDF se abre con «Vista previa». Las acciones principales permanecen en una barra inferior.

## Movimiento
Solo como respuesta a una acción: pulsación 120 ms, menús 150 ms, diálogos 200 ms, avisos 300 ms. Nada se anima al teclear ni al añadir líneas con el teclado. Se respeta `prefers-reduced-motion`.

## Qué se tomó de cada skill
| Skill | Aplicado | Descartado y por qué |
| --- | --- | --- |
| frontend-design | Paleta nacida del objeto real, un solo gesto llamativo, textos en voz activa, sin rótulos en mayúsculas | — |
| ui-ux-pro-max | Estructura lateral + filtros + tabla, densidad alta, acciones en lote, aviso de cambios sin guardar, errores junto al campo | Poppins/Open Sans y azul marino + verde (genéricos); la franja de KPI, porque se pidió evitarla |
| web-design-guidelines | Semántica, foco, URL con filtros, objetivos táctiles, `Intl` | Title Case: en español se usa mayúscula solo inicial |
| emil-design-eng | Duraciones, curvas, origen de los menús, `:active`, sin animación en acciones de teclado | Muelles y escalonados: no aportan a una tarea repetitiva |
