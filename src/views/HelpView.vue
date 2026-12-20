<script setup lang="ts">
import { useDataStore } from '@/stores/data'

const data = useDataStore()
const questions: [string, string][] = [
  ['Me he equivocado en una factura finalizada', 'Ábrela y pulsa «Rectificar…». Puedes anularla o sustituirla: se crea un borrador en la serie de rectificativas y la original se conserva tal como estaba.'],
  ['He borrado un borrador, ¿qué pasa con su número?', 'Queda libre y se vuelve a proponer, para que no haya huecos.'],
  ['Cambio los datos de un cliente, ¿cambian sus facturas?', 'Solo los borradores. Las finalizadas guardan los datos que tenía el cliente ese día.'],
  ['Se cerró la ventana sin guardar', 'Entra en «Nueva factura». Si quedó algo a medias, aparece un aviso para recuperarlo.'],
  ['Quiero enviar todas las facturas de un mes', 'En Inicio, «Descargar el mes» prepara un ZIP con las finalizadas del mes actual. Para otras, márcalas en Facturas y pulsa «Descargar seleccionadas».'],
  ['¿Qué impuesto tengo que poner?', 'El que te indique tu asesoría. La aplicación no lo decide ni comprueba la normativa: solo calcula lo que elijas.'],
  ['No veo mis facturas', 'Comprueba que usas el mismo navegador y el mismo ordenador de siempre. Si has cambiado de equipo, restaura una copia desde Ajustes.'],
]
</script>

<template>
  <div class="page help">
    <header><h1>Ayuda</h1><p class="soft">Lo necesario para hacer una factura y no perder ninguna.</p></header>

    <section class="panel panel--body block" aria-labelledby="a-hacer">
      <h2 id="a-hacer">Hacer una factura</h2>
      <ol class="steps">
        <li><h3>Elige el cliente</h3><p>Se rellenan solos sus condiciones de pago, su referencia y su centro habitual.</p></li>
        <li><h3>Escribe los albaranes</h3><p>Referencia, <kbd>Intro</kbd>, importe, <kbd>Intro</kbd>. La palabra «ALBARÁN» se añade sola.</p></li>
        <li><h3>Revisa los totales</h3><p>Añade manipulación, envío o descuentos si los hay, y elige el impuesto.</p></li>
        <li><h3>Finaliza y descarga</h3><p>La factura queda bloqueada y el PDF es idéntico a la vista previa.</p></li>
      </ol>
      <RouterLink class="btn btn--primary start" :to="{ name: 'invoice-new' }">Hacer una factura</RouterLink>
    </section>

    <div class="pair">
      <section class="block" aria-labelledby="a-rapido">
        <h2 id="a-rapido">Ir más rápido</h2>
        <dl class="list">
          <div><dt><kbd>Intro</kbd></dt><dd>Pasa de la referencia al importe y abre el albarán siguiente.</dd></div>
          <div><dt><kbd>Ctrl</kbd> + <kbd>S</kbd></dt><dd>Guarda sin salir de la factura.</dd></div>
          <div><dt>Pegar</dt><dd>Copia dos columnas de Excel, referencia e importe, y pégalas en la lista.</dd></div>
          <div><dt>Crear otra</dt><dd>«Guardar y crear otra» mantiene el cliente y la fecha.</dd></div>
        </dl>
      </section>
      <section class="block" aria-labelledby="a-estados">
        <h2 id="a-estados">Qué significa cada estado</h2>
        <dl class="list">
          <div><dt><span class="tag tag--draft">Borrador</span></dt><dd>Se puede cambiar o borrar. Su PDF lleva la marca «BORRADOR».</dd></div>
          <div><dt><span class="tag tag--issued">Finalizada</span></dt><dd>Es definitiva: ni se modifica ni se borra.</dd></div>
          <div><dt><span class="tag tag--rectified">Rectificada</span></dt><dd>Otra factura la corrige. Ambas se conservan.</dd></div>
        </dl>
      </section>
    </div>

    <section class="block" aria-labelledby="a-dudas">
      <h2 id="a-dudas">Dudas habituales</h2>
      <div class="panel">
        <details v-for="[question, answer] in questions" :key="question"><summary>{{ question }}</summary><p>{{ answer }}</p></details>
      </div>
    </section>

    <section class="notice" aria-label="Copias de seguridad">
      <p>
        <strong>Tus datos están solo en este navegador.</strong>
        {{ data.settings.lastBackupAt ? 'Repite la copia de seguridad a menudo' : 'Haz una copia de seguridad' }} y guárdala fuera de este ordenador.
      </p>
      <RouterLink class="btn" :to="{ name: 'settings', query: { ir: 'copia' } }">Ir a la copia</RouterLink>
    </section>
  </div>
</template>

<style scoped>
.help { max-width: 1040px; gap: var(--s6); }
.block { display: grid; gap: var(--s4); align-content: start; }
.start { justify-self: start; }
.steps { counter-reset: paso; display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: var(--s5); }
.steps li { counter-increment: paso; }
.steps li::before { content: counter(paso); font: 400 2rem / 1.2 var(--font-display); }
.pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); gap: var(--s6); }
.list > div { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: var(--s3); padding: var(--s3) 0; border-top: 1px solid var(--border); }
.list dt { font-weight: var(--weight-medium); }
kbd { padding: 1px 6px; border: 1px solid var(--border-strong); border-radius: 4px; background: var(--surface); font: inherit; font-size: var(--size-sm); }
details + details { border-top: 1px solid var(--border); }
summary { padding: var(--s3) var(--s4); font-weight: var(--weight-medium); cursor: pointer; }
summary:hover { background: var(--surface-soft); }
details p { padding: 0 var(--s4) var(--s4); max-width: 70ch; }
</style>
