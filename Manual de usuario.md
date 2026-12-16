# Manual de usuario — EasyReq

Guía completa para analistas, líderes de equipo y desarrolladores que usan **EasyReq** para redactar, revisar, aprobar y exportar requerimientos de software, con apoyo opcional de inteligencia artificial.

> Las capturas corresponden a la versión actual del sistema y se encuentran en [`docs/manual/`](docs/manual/).

---

## Contenido

1. [Conceptos básicos](#1-conceptos-básicos)
2. [Acceso y cuenta](#2-acceso-y-cuenta)
3. [Navegación general](#3-navegación-general)
4. [Proyectos y colaboraciones](#4-proyectos-y-colaboraciones)
5. [Equipos globales](#5-equipos-globales)
6. [Equipos dentro de un proyecto](#6-equipos-dentro-de-un-proyecto)
7. [Notificaciones e invitaciones](#7-notificaciones-e-invitaciones)
8. [Requerimientos: lista, filtros y atajos](#8-requerimientos-lista-filtros-y-atajos)
9. [Redactar un requerimiento](#9-redactar-un-requerimiento)
10. [Mis APIs de IA (BYOK)](#10-mis-apis-de-ia-byok)
11. [Generación con IA](#11-generación-con-ia)
12. [Contexto del proyecto](#12-contexto-del-proyecto)
13. [Aprobación, comentarios e historial](#13-aprobación-comentarios-e-historial)
14. [Exportar la especificación](#14-exportar-la-especificación)
15. [Patrones y modelos](#15-patrones-y-modelos)
16. [Ayuda, atajos y modo oscuro](#16-ayuda-atajos-y-modo-oscuro)
17. [Tabla de permisos](#17-tabla-de-permisos)
18. [Preguntas frecuentes](#18-preguntas-frecuentes)

---

## 1. Conceptos básicos

| Concepto | Qué es |
| --- | --- |
| **Proyecto** | El sistema de software que vas a especificar. Contiene requerimientos, equipos y documentos de contexto. |
| **Requerimiento** | Una necesidad del sistema, con identificador consecutivo dentro de su proyecto (`REQ-001`, `REQ-002`…). |
| **Equipo** | Grupo de personas con roles. Es **global**: se crea una vez y se puede asignar a varios proyectos. |
| **Líder de equipo** | Persona con el rol *Líder de Equipo*. Es la única que **aprueba o devuelve** los requerimientos de su equipo. |
| **Modelo y patrón** | Plantilla de redacción (por ejemplo, EARS) que da estructura al enunciado. |
| **API propia (BYOK)** | Clave personal de Google Gemini, OpenAI o Anthropic que cada usuario registra para usar la IA con su propia cuota. |

**Ciclo de vida de un requerimiento:**

```mermaid
stateDiagram-v2
    [*] --> Pendiente: Se registra
    Pendiente --> Aprobado: El líder aprueba
    Pendiente --> Devuelto: El líder devuelve
    Pendiente --> Rechazado: El líder rechaza
    Devuelto --> Pendiente: El autor corrige y reenvía
    Aprobado --> Implementado: Se marca como implementado
    Implementado --> Aprobado: Se reabre
    state "Pendiente de aprobación" as Pendiente
```

---

## 2. Acceso y cuenta

### 2.1 Iniciar sesión

Entra a la aplicación y escribe tu correo y contraseña en la pestaña **Iniciar sesión**. También puedes usar **Iniciar sesión con Google**. Si olvidaste tu contraseña, escribe tu correo y pulsa **¿Olvidaste tu contraseña?** para recibir un enlace de recuperación.

![Pantalla de inicio de sesión](docs/manual/01-login-iniciar-sesion.png)

### 2.2 Registrarte

1. Cambia a la pestaña **Registrarse**.
2. Completa **Nombre completo**, **Profesión / Especialidad** (puedes elegir varias), **País**, **Correo electrónico** y **Contraseña**.
3. La contraseña debe tener mínimo 8 caracteres, una mayúscula y un número; el carácter especial es opcional. Una lista de requisitos te indica cuáles ya cumples.
4. Pulsa **Crear cuenta**.

![Formulario de registro](docs/manual/02-login-registrarse.png)

> **Verifica tu correo.** Si te registraste con contraseña, recibirás un correo de verificación. Hasta confirmarlo no podrás entrar a la aplicación.

### 2.3 Menú de la cuenta y perfil

Pulsa tu avatar (esquina superior derecha) para abrir el menú con cuatro opciones: **Configurar perfil**, **Mis APIs de IA**, **Modo oscuro / Modo claro** y **Cerrar sesión**.

![Menú de la cuenta](docs/manual/07a-menu-cuenta.png)

En **Configurar perfil** puedes cambiar tu nombre, profesiones y país. El correo está vinculado a tu cuenta y no se puede modificar.

![Configuración del perfil](docs/manual/07-perfil-usuario.png)

---

## 3. Navegación general

La barra superior está disponible en todas las pantallas:

- **Proyectos**: tablero principal.
- **Equipos**: equipos globales.
- **Patrones y modelos**: catálogo de plantillas.
- **Ayuda**: guía rápida y tabla de permisos.
- **Campana**: invitaciones y solicitudes pendientes.
- **Avatar**: menú de la cuenta.

Junto a los títulos verás un icono **?**: muestra u oculta una pista breve sobre la pantalla. Las pistas azules se pueden cerrar con la **X**.

---

## 4. Proyectos y colaboraciones

### 4.1 Tablero de proyectos

La pantalla **Proyectos** lista **Mis proyectos** y **Proyectos de la comunidad**. Cada tarjeta muestra el nombre, estado, descripción, tipo de sistema, naturaleza, cantidad de requerimientos y equipos, y una barra con el avance de aprobación. Con el buscador y los filtros por **estado**, **naturaleza** y **colaboración** puedes encontrar un proyecto rápidamente.

![Tablero de proyectos](docs/manual/03-tablero-proyectos.png)

Para entrar a un proyecto, pulsa su tarjeta. El lápiz edita el proyecto y el bote de basura (solo si lo creaste tú) lo elimina.

### 4.2 Crear un proyecto

1. Pulsa **Nuevo proyecto**.
2. Escribe el **Nombre del proyecto** (obligatorio).
3. Elige **Tipo de sistema**, **Estado del proyecto** y **Naturaleza** (Materia, Ayudantía, Beca o Independiente).
4. Agrega una **Descripción** opcional.
5. Si forma parte de una campaña, marca **Proyecto en colaboración** y elige cuáles.
6. Pulsa **Crear proyecto**.

![Modal Nuevo proyecto](docs/manual/04-modal-nuevo-proyecto.png)

> Eliminar un proyecto borra también sus requerimientos, comentarios, historial y archivos de contexto. Solo puede hacerlo quien lo creó.

### 4.3 Colaboraciones y campañas

Una **colaboración** agrupa varios proyectos que pertenecen a una misma iniciativa (por ejemplo, un curso o una convocatoria). Pulsa **Colaboraciones** para crear una (nombre obligatorio y descripción opcional), elegir qué proyectos incluye y consultar las existentes.

![Colaboraciones y campañas](docs/manual/05-modal-colaboraciones.png)

---

## 5. Equipos globales

En **Equipos** ves todos los equipos del sistema. Usa **Todos los equipos / Mis equipos** para filtrar y el buscador para encontrar por nombre, descripción o integrante. Si no eres líder de un equipo, lo verás como **Solo lectura**.

![Equipos globales](docs/manual/19-equipos-globales.png)

- **Crear un equipo:** pulsa **Nuevo equipo**, escribe nombre y descripción. Quedas registrado como **Líder de Equipo**.
- **Gestionar integrantes (solo líderes):** abre el equipo para invitar personas por correo, asignar uno o varios roles (*Líder de Equipo*, *Analista de Requisitos*, *Desarrollador*, *Tester QA*, *Product Owner*), quitar integrantes o editar los datos del equipo.
- **Historial de miembros:** registra altas, bajas y cambios de rol o estado.

> Todo equipo debe conservar al menos un líder.

---

## 6. Equipos dentro de un proyecto

Dentro de un proyecto, la pestaña **Equipos** muestra los equipos asignados, su estado (**Activo** o **Desvinculado**), los integrantes locales y quién los lidera.

![Pestaña Equipos del proyecto](docs/manual/17-proyecto-equipos.png)

- **Nuevo equipo:** crea un equipo y lo asigna al proyecto en un solo paso.
- **Vincular equipo existente:**
  - Si tú lideras el equipo y creaste el proyecto, el vínculo es inmediato.
  - Si lo lidera otra persona, se envía una **solicitud** que su líder debe aceptar desde la campana.
- **Desvincular:** requiere el acuerdo entre el creador del proyecto y el líder del equipo; el equipo queda como *Desvinculado* sin perder su historial.
- **Ajustes locales:** dentro del proyecto puedes cambiar los roles de un integrante, activarlo o desactivarlo y agregar colaboradores exclusivos de ese proyecto. **Estos cambios no afectan al equipo global ni a otros proyectos.**

> **Importante:** un proyecto necesita al menos un equipo para registrar requerimientos, porque el líder del equipo es quien los aprueba.

---

## 7. Notificaciones e invitaciones

La **campana** de la barra superior muestra las invitaciones para unirte a un equipo y las solicitudes de vincular o desvincular equipos de proyectos. Desde ahí puedes **aceptar** o **rechazar** cada una. El contador se actualiza al cargar la página y al volver a la pestaña.

![Notificaciones](docs/manual/06-notificaciones-campana.png)

---

## 8. Requerimientos: lista, filtros y atajos

### 8.1 Vista de la lista

Al entrar a un proyecto verás tres pestañas: **Requerimientos**, **Equipos** y **Contexto**, cada una con su contador. En la lista:

- **Estados:** el control segmentado filtra por *Todos*, *Pendiente de aprobación*, *Devuelto*, *Rechazado*, *Aprobado* e *Implementado*, con el número de requerimientos de cada uno.
- **Buscador:** busca por texto del enunciado o por número (`REQ-014` o `14`).
- **Cada fila** muestra el identificador (clic para copiarlo), el estado, el enunciado, la clasificación (módulo, tipo, prioridad, modelo y modalidad), el autor, quién aprobó y la fecha.
- **Acciones de la fila:** comentarios (con contador), editar, aprobar/devolver o marcar implementado según tu rol, y el menú **⋯**.

![Lista de requerimientos](docs/manual/09-requerimientos-lista-sintaxis.png)

El menú **⋯** ofrece: **Copiar enunciado**, **Copiar REQ-XXX**, **Ver historial de cambios**, **Insertar uno después de REQ-XXX** y **Eliminar**.

### 8.2 Filtros, agrupación y orden

Pulsa **Filtros** para abrir el panel:

| Filtro | Opciones |
| --- | --- |
| **Tipo** | Funcional, Usabilidad, Confiabilidad, Rendimiento, Soporte / Mantenibilidad |
| **Modelo** | Modelos de requisitos disponibles |
| **Módulo** | Módulos usados en el proyecto o *Sin módulo* |
| **Agrupar** | Sin agrupar, Por tipo, Por modelo |
| **Ordenar** | Por número, Más recientes, Más antiguos, Por estado |

Los filtros activos aparecen como chips que se quitan con un clic, o todos a la vez con **Quitar filtros**. Tu selección se recuerda mientras dure la sesión.

![Panel de filtros](docs/manual/10-requerimientos-filtros.png)

### 8.3 Atajos de teclado

Pulsa `?` (o **Atajos**) para ver la lista de atajos:

![Atajos de teclado](docs/manual/16-modal-atajos-teclado.png)

| Tecla | Acción |
| --- | --- |
| `J` / `K` | Bajar o subir por la lista |
| `A` | Aprobar el requerimiento marcado (si eres líder) |
| `D` | Devolverlo a su autor para corrección (si eres líder) |
| `R` | Rechazarlo definitivamente (si eres líder) |
| `E` | Editarlo |
| `C` | Ver sus comentarios |
| `N` | Nuevo requerimiento |
| `/` | Buscar |
| `Esc` | Quitar la marca |

Al revisar propuestas de la IA una por una: `S` selecciona, `X` descarta y las flechas cambian de propuesta.

### 8.4 Eliminar con «Deshacer»

Al eliminar un requerimiento desaparece de inmediato y aparece un aviso con el botón **Deshacer**. Si no lo pulsas a tiempo, se borra definitivamente junto con sus comentarios y los siguientes se renumeran.

---

## 9. Redactar un requerimiento

Pulsa **Nuevo requerimiento** (o la tecla `N`). Debes ser miembro del proyecto y que este tenga al menos un equipo.

![Modal Nuevo requerimiento](docs/manual/11-modal-nuevo-requerimiento.png)

1. **Tipo de requerimiento** (opcional): Funcional, Usabilidad, etc.
2. **Modelo de requisitos y Patrón** (opcional): por ejemplo, *EARS* con el patrón *State-Driven*. Se muestra la plantilla, y **Usar plantilla** la copia al enunciado para completarla.
3. **Enunciado del requerimiento** (obligatorio): mientras escribes, EasyReq **resalta con colores cada parte** del patrón (en el ejemplo: *Estado*, *Sistema* y *Respuesta del sistema*). Si aún no reconoce la estructura, te lo indica con un aviso orientativo.
4. **Modalidad, Equipo, Módulo y Prioridad (MoSCoW)** en la parte inferior del formulario:
   - **Equipo** es obligatorio: su líder será quien apruebe el requerimiento y **no se puede cambiar después**.
   - **Módulo**: elige uno existente u **Otro (escribir)**.
   - **Prioridad**: Must, Should, Could o Won't.
5. Guarda con **Registrar requerimiento** (o `Ctrl + Enter`), o con **Guardar y añadir otro** para seguir capturando conservando la clasificación.

Cada requerimiento recibe un identificador consecutivo (`REQ-001`, `REQ-002`…). Nace en estado **Pendiente de aprobación**. Si cierras el formulario con cambios sin guardar, se te pedirá confirmación.

**Insertar entre dos requerimientos:** en el menú **⋯** de una fila elige **Insertar uno después de REQ-XXX**. El nuevo toma el siguiente número y los posteriores suben un número.

**Editar:** pulsa el lápiz de la fila.

- Si está *Pendiente de aprobación* o *Devuelto*, solo su autor puede corregirlo.
- Si está *Rechazado*, es definitivo y no se puede editar ni reenviar.
- Una vez *Aprobado* o *Implementado*, solo el líder del equipo del requerimiento o el creador del proyecto puede editarlo.

---

## 10. Mis APIs de IA (BYOK)

EasyReq no usa una llave compartida: **cada persona conecta sus propias APIs** y las generaciones consumen su propia cuota. Ábrelo desde el menú del avatar → **Mis APIs de IA**, o con el botón **Mis APIs** en el formulario de generación.

![Mis APIs de IA](docs/manual/08-mis-apis-ia-byok.png)

- **Agregar API:** elige el proveedor (**Google Gemini**, **OpenAI** o **Anthropic Claude**), un nombre descriptivo, el modelo, la clave y, si quieres, una **meta diaria de tokens** para recibir avisos preventivos al 80 % y al 100 %.
- Tu clave se **valida al guardar** y se **cifra** en el servidor. Nunca se vuelve a mostrar completa: solo verás una máscara.
- Puedes registrar varias claves y marcar una como **Predeterminada**.
- Cada clave muestra su estado (**Disponible**, límite alcanzado o inválida) y las **llamadas y tokens del día**. El botón **Actualizar consumo** refresca las cifras.
- Con los iconos de cada clave puedes **probar la conexión**, **editar** o **eliminar**.

> Los proveedores gratuitos tienen límites por minuto y por día. Si uno se agota, cambia de API en el selector y continúa.

---

## 11. Generación con IA

### 11.1 Un requerimiento

En la tarjeta **Generar con IA** del formulario:

1. En **API a usar** elige una de tus claves.
2. Describe la funcionalidad con tus propias palabras.
3. (Opcional) Ajusta la **Estrictez** y agrega hasta **3 ejemplos** (**+**) para que la IA imite su estilo.
4. Pulsa **Generar** (o `Enter`; `Shift + Enter` inserta un salto de línea).

La IA redacta el enunciado siguiendo el patrón elegido, sugiere el tipo y marca la modalidad **Generado con IA**. **Revísalo antes de guardar.**

**Niveles de estrictez:**

| Nivel | Comportamiento |
| --- | --- |
| Baja | Completa detalles habituales del dominio. |
| Media | Deduce lo evidente sin inventar cifras, plazos ni tecnologías. |
| **Alta** (predeterminada) | Se ciñe a lo que escribiste y al contexto del proyecto; usa `(por definir)` donde ninguno de los dos da el dato. |
| Máxima | Conserva tus palabras de forma literal. |

> Si el texto no describe algo que el sistema deba hacer (saludos, ruido o preguntas), la IA no genera nada y te explica qué falta.

### 11.2 Varios requerimientos

Activa el interruptor **Varios requerimientos**:

![Generación de varios requerimientos](docs/manual/12-modal-generacion-iterativa-ia.png)

- **Generación Completa:** la IA propone un **mapa de áreas** del sistema, tú lo ajustas (agregar, renombrar, reordenar o quitar áreas) y luego redacta área por área hasta cubrirlo. **Alcance:** que lo decida la IA, sistema completo o solo el módulo pedido.
- **Generación Rápida:** una sola pasada con un conjunto de propuestas.

En ambos casos, la IA asigna **prioridad MoSCoW**, indica si cada propuesta es **explícita** (viene de tu pedido o del contexto) o **inferida**, y marca los **posibles duplicados** frente a lo que ya existe en el proyecto.

**Revisar y registrar:**
1. Edita el texto de cualquier propuesta y marca o descarta las que quieras.
2. Los filtros solo cambian lo que ves; no borran lo que ya marcaste.
3. Elige el **Equipo** y pulsa **Registrar N requerimientos**. Se pedirá confirmación y quedarán **Pendientes de aprobación** con la modalidad *Generado con IA*; el área de la IA se guarda como **módulo**.

**Si se interrumpe** (recarga, falla de red o límite de la API): al volver a entrar, EasyReq te ofrece **reanudar la generación** desde el área en que quedó sin perder lo ya generado. También puedes cambiar de API y reanudar con la nueva.

---

## 12. Contexto del proyecto

La pestaña **Contexto** guarda documentos que la IA toma como referencia al generar requerimientos.

![Pestaña Contexto](docs/manual/18-proyecto-contexto.png)

- **Subir archivos:** PDF, Markdown (`.md`) o texto (`.txt`) de hasta **15 MB**. También puedes arrastrarlos a la zona punteada. Para los PDF se necesita una API propia que extraiga el texto.
- **Crear archivo:** redacta un `.md` o `.txt` directamente en el editor integrado.
- **Nueva carpeta:** organiza los documentos. Lo que está en la **raíz** se usa **siempre** como contexto; el contenido de una **carpeta** solo entra cuando la eliges en el formulario de generación.
- Cada archivo permite **renombrar**, **mover**, **descargar** el original y **eliminar**.

---

## 13. Aprobación, comentarios e historial

### 13.1 Aprobar, devolver o rechazar

El **líder del equipo** del requerimiento ve tres botones en la fila (o usa `A`, `D` y `R`):

- ✔ **Aprobar:** pasa a *Aprobado*, queda registrado quién aprobó.
- ↩ **Devolver:** pasa a *Devuelto* para que el autor lo corrija y vuelva a enviarlo.
- ✖ **Rechazar:** pasa a *Rechazado* de forma definitiva (no se puede editar ni reenviar).

Nadie puede aprobar sus propios requerimientos a menos que, además, sea líder del equipo asignado.

Si fue devuelto, su **autor** lo corrige y pulsa **Reenviar a aprobación**: vuelve a *Pendiente de aprobación*.

Un requerimiento *Aprobado* puede marcarse como **Implementado** por el líder del equipo o el creador del proyecto cuando el desarrollo termina, y **reabrirse** para volver a *Aprobado*.

### 13.2 Comentarios

Pulsa el icono de comentarios de la fila (o `C`). El hilo se actualiza **en tiempo real** para todos los miembros del proyecto.

![Comentarios de un requerimiento](docs/manual/14-modal-comentarios.png)

- Escribe en **Escribe un comentario** y pulsa **Publicar**.
- Puedes **editar** tus propios comentarios (aparecerá *Corregido*) o **eliminarlos** con opción de deshacer. El creador del proyecto también puede eliminar comentarios ajenos.

### 13.3 Historial de cambios y restauración

En **⋯ → Ver historial de cambios** se muestra, de más reciente a más antiguo, quién hizo cada cambio, cuándo, el cambio de estado y los textos anteriores y nuevos.

![Historial de cambios](docs/manual/13-modal-historial-versiones.png)

Si tienes permiso para editar el requerimiento, puedes **restaurar una versión** desde su entrada del historial: se recuperan los valores de esa versión y la restauración queda registrada como un cambio nuevo. El historial **no se puede editar ni borrar**.

---

## 14. Exportar la especificación

Pulsa **Exportar** en el encabezado del proyecto. El documento se genera en tu navegador, con los mismos identificadores y orden de la pantalla.

![Exportar requerimientos](docs/manual/15-modal-exportar.png)

- **Formato:** PDF, Markdown o Word (`.doc`).
- **Requerimientos a incluir:** *Los visibles en pantalla* (respeta búsqueda y filtros) o *Todos los del proyecto*.
- **Organización:** *En el orden de la pantalla* o *Agrupados por tipo FURPS*.

El documento incluye el nombre y la descripción del proyecto y, por cada requerimiento, su identificador, texto, tipo, patrón y demás clasificación. Si el proyecto no tiene requerimientos, o ninguno coincide con los filtros, no se genera un documento vacío.

---

## 15. Patrones y modelos

El catálogo agrupa las plantillas de redacción por modelo (*EARS*, *Sistemas Embebidos y Programables* y *Modelo Dr. Reyes*). Filtra por modelo, busca por nombre o sintaxis y pulsa el icono de copiar para llevarte la plantilla al portapapeles.

![Catálogo de patrones y modelos](docs/manual/20-catalogo-patrones.png)

El patrón del **Modelo Dr. Reyes** (*Lenguaje Natural Estructurado*) sigue la forma:

`[Actor] + [Acción] + [Objeto de Acción] + [Datos de entrada] + [Resultado esperado].`

> El catálogo es de solo lectura: los patrones no se editan ni se eliminan.

---

## 16. Ayuda, atajos y modo oscuro

La pantalla **Ayuda** resume cada módulo y la tabla de permisos.

![Centro de ayuda](docs/manual/21-centro-ayuda.png)

**Modo oscuro:** en el menú del avatar elige **Modo oscuro** (y **Modo claro** para volver). Tu elección se conserva en el dispositivo.

![Modo oscuro](docs/manual/22-modo-oscuro.png)

EasyReq también se puede **instalar como aplicación** desde el navegador.

---

## 17. Tabla de permisos

| Acción | Quién puede hacerla |
| --- | --- |
| Ver proyectos, requerimientos, equipos y patrones | Cualquier usuario con sesión |
| Crear proyectos, equipos y colaboraciones | Cualquier usuario con sesión |
| Editar un proyecto | Su creador y miembros de equipos vinculados |
| Eliminar un proyecto | Únicamente su creador |
| Vincular o desvincular un equipo de un proyecto | El creador del proyecto y el líder del equipo, de común acuerdo |
| Gestionar integrantes y roles de un equipo | Su líder |
| Ajustes locales de integrantes en un proyecto | El creador del proyecto y el líder del equipo |
| Crear e insertar requerimientos, generar con IA | Miembros del proyecto |
| Corregir un requerimiento pendiente o devuelto | Solo su autor |
| Reenviar un requerimiento devuelto a aprobación | Solo su autor |
| **Aprobar, devolver o rechazar** un requerimiento | **Solo el líder del equipo del requerimiento** |
| Editar, implementar, reabrir o eliminar un requerimiento aprobado/implementado | Líder del equipo del requerimiento o creador del proyecto |
| Comentar, ver el historial y restaurar versiones | Miembros del proyecto |
| Eliminar comentarios ajenos | El creador del proyecto |
| Subir y organizar documentos de contexto | Miembros del proyecto |
| Exportar la especificación | Cualquier usuario con sesión |

**Miembro del proyecto** = quien creó el proyecto o participa activamente en un equipo vinculado a él.

---

## 18. Preguntas frecuentes

**No puedo crear requerimientos.** Verifica que seas miembro del proyecto y que el proyecto tenga al menos un equipo activo.

**El botón de aprobar no aparece.** Solo lo ven los líderes del equipo asignado al requerimiento, y únicamente mientras está *Pendiente de aprobación*.

**No puedo editar un requerimiento.** Si está pendiente, debe decidir el líder; si está rechazado, solo su autor puede corregirlo.

**La IA dice que no puede generar.** Configura una API en **Mis APIs de IA** y selecciónala en el formulario. Si el texto es muy escaso o no describe una necesidad del sistema, detállalo más.

**Me aparece un límite de la API.** Revisa el consumo en **Mis APIs de IA**; los planes gratuitos tienen topes por minuto y día. Espera o cambia de API y reanuda.

**Recargué la página en mitad de una generación.** Al volver a entrar, acepta **Reanudar la generación** para continuar sin perder lo generado.

**Quiero cambiar el equipo de un requerimiento.** No es posible: el equipo define qué líder lo aprueba. Crea uno nuevo con el equipo correcto.
