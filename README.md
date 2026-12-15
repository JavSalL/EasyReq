# EasyReq

Plataforma web colaborativa para redactar, revisar, aprobar y exportar requerimientos de software, con apoyo opcional de Inteligencia Artificial bajo un modelo **BYOK** (*Bring Your Own Key*).

> **¿Buscas aprender a usar la aplicación?** Consulta el **[Manual de usuario](Manual%20de%20usuario.md)**, con la guía paso a paso y capturas de todas las pantallas en [`docs/manual/`](docs/manual/).

---

## Características principales

- **Proyectos y colaboraciones:** organización de proyectos por tipo de sistema, estado y naturaleza, con agrupación por campañas o iniciativas.
- **Equipos globales y locales:** equipos reutilizables entre múltiples proyectos con gestión bilateral de vínculos, roles y ajustes locales por proyecto.
- **Redacción estructurada:** apoyo de modelos y patrones (*EARS*, *Sistemas Embebidos y Programables* y *Modelo Dr. Reyes*) con resaltado sintáctico en vivo, clasificación por tipo y prioridad **MoSCoW**.
- **Flujo de aprobación y trazabilidad:** revisión por líder de equipo (sin autoaprobación), comentarios en tiempo real, bitácora inmutable de cambios con restauración de versiones y exportación a **PDF**, **Word (`.doc`)** y **Markdown (`.md`)**.
- **Asistencia de IA multi-proveedor (BYOK):** soporte para **Google Gemini**, **OpenAI** y **Anthropic Claude** usando claves personales cifradas en el borde, con generación individual, rápida e iterativa por áreas y respaldo con documentos de contexto del proyecto.

---

## Tecnologías

- **Frontend:** Next.js 16 (App Router con exportación estática en `out/`), React 19, TypeScript, Tailwind CSS 4, Lucide React, jsPDF y `react-hot-toast`.
- **Autenticación y base de datos:** Firebase Authentication y Cloud Firestore (`firestore.rules`), desplegado en Firebase Hosting.
- **Proxy de IA:** Cloudflare Workers y Cloudflare D1 (`workers/ai-proxy/`), con verificación de JWT de Firebase (`jose`) y cifrado AES-256-GCM en reposo para las llaves BYOK.

---

## Inicio rápido (desarrollo local)

### Requisitos previos

- Node.js instalado.
- Un proyecto de Firebase (Authentication y Cloud Firestore configurados).
- *(Opcional, para usar generación con IA en local)* Wrangler / Cloudflare Workers local.

### 1. Configurar la aplicación web

```bash
npm install
```

Crea tu archivo `.env.local` a partir de `.env.example`:

```env
NEXT_PUBLIC_AI_API_URL=https://easyreq-ai.easy-req.workers.dev

NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=easy-req.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=easy-req
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=easy-req.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=203804152603
NEXT_PUBLIC_FIREBASE_APP_ID=
```

> Nunca coloques llaves personales de IA ni secretos de cifrado en `.env.local` ni en variables `NEXT_PUBLIC_*`.

### 2. Levantar el Worker de IA *(opcional)*

Consulta [`workers/ai-proxy/README.md`](workers/ai-proxy/README.md) para los detalles completos de configuración. En resumen:

```bash
cd workers/ai-proxy
npm install
# Configura API_KEYS_SECRET en workers/ai-proxy/.dev.vars (usa .dev.vars.example como guía)
npm run db:init:local
npm run dev
```

### 3. Iniciar el servidor de desarrollo

En la raíz del repositorio:

```bash
npm run dev
```

Abre [http://localhost:3000](http://localhost:3000) en tu navegador.

---

## Comandos principales

| Comando | Descripción |
| --- | --- |
| `npm run dev` | Inicia el servidor de desarrollo en `http://localhost:3000` |
| `npm run build` | Genera la compilación estática optimizada en `out/` |
| `npm run lint` | Ejecuta ESLint sobre el proyecto |
| `firebase deploy` | Despliega reglas de Firestore y el sitio estático de `out/` |

---

## Documentación del repositorio

- **[Manual de usuario](Manual%20de%20usuario.md)** — Guía completa de uso del sistema con capturas de pantalla.
- **[Guía de contribución](CONTRIBUTING.md)** — Flujo de tickets, ramas, commits y Pull Requests.
- **[Administración de la configuración](CONFIGURACION.md)** — Elementos de configuración, convenciones y líneas base.
- **[Guía de diseño](DESIGN.md)** — Lineamientos visuales de la interfaz.
- **[Proxy de IA (BYOK)](workers/ai-proxy/README.md)** — Arquitectura y despliegue del Worker en Cloudflare.
