import { collection, getDocs, addDoc, limit, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { 
  Profesion, 
  TipoSistema, 
  Rol, 
  Estado, 
  EstadoProyecto,
  NaturalezaProyecto,
  Modalidad, 
  TipoRequerimiento, 
  Modelo 
} from '../database.types';

// ==========================================
// ESTADOS Y MODALIDADES DE LA APROBACIÓN (KAN-18)
// ==========================================
// Estos dos textos no son etiquetas: `firestore.rules` los compara literalmente
// (`esEstadoPendienteAprobacion`) y el servicio los busca por nombre. Si cambia
// uno, hay que cambiarlo en tres sitios: aquí, en las reglas y en la lista blanca
// de `match /estados`. Están juntos y comentados para que el trío no se rompa en
// silencio.

/** Estado en el que nace un requerimiento y al que vuelve cuando su autor lo reenvía. */
export const ESTADO_PENDIENTE_APROBACION = 'Pendiente de aprobación';
/** Estado al que pasa cuando el líder del equipo lo aprueba. */
export const ESTADO_APROBADO = 'Aprobado';
/** Estado al que pasa cuando el líder lo devuelve al autor para corrección y reenvío. */
export const ESTADO_DEVUELTO = 'Devuelto';
/** Estado al que pasa cuando el líder lo rechaza definitivamente. */
export const ESTADO_RECHAZADO = 'Rechazado';
/**
 * Estado final del desarrollo: el requerimiento aprobado ya se programó. Se mueve a
 * mano desde la tarjeta (marcar como implementado) y se puede deshacer (reabrir).
 * `firestore.rules` lo admite en la lista blanca de `match /estados` y el seed lo
 * siembra; los tres textos tienen que seguir coincidiendo.
 */
export const ESTADO_IMPLEMENTADO = 'Implementado';
/** Modalidad que el botón de generar con IA marca solo. */
export const MODALIDAD_GENERADO_IA = 'Generado con IA';

// ==========================================
// CATÁLOGOS DE PROYECTO (`estado_proyecto` y `naturaleza_proyecto`)
// ==========================================
export const ESTADO_PROYECTO_EN_PROGRESO = 'En progreso';
export const ESTADO_PROYECTO_PAUSADO = 'Pausado';
export const ESTADO_PROYECTO_FINALIZADO = 'Finalizado';
export const ESTADO_PROYECTO_CANCELADO = 'Cancelado';

export const ESTADOS_PROYECTO_INICIALES = [
  ESTADO_PROYECTO_EN_PROGRESO,
  ESTADO_PROYECTO_PAUSADO,
  ESTADO_PROYECTO_FINALIZADO,
  ESTADO_PROYECTO_CANCELADO,
] as const;

export const NATURALEZA_PROYECTO_MATERIA = 'Materia';
export const NATURALEZA_PROYECTO_AYUDANTIA = 'Ayudantía';
export const NATURALEZA_PROYECTO_BECA = 'Beca';
export const NATURALEZA_PROYECTO_INDEPENDIENTE = 'Independiente';

export const NATURALEZAS_PROYECTO_INICIALES = [
  NATURALEZA_PROYECTO_MATERIA,
  NATURALEZA_PROYECTO_AYUDANTIA,
  NATURALEZA_PROYECTO_BECA,
  NATURALEZA_PROYECTO_INDEPENDIENTE,
] as const;

// ==========================================
// SEEDING DE CATÁLOGOS BASE
// (Siembra idempotente de catálogos iniciales en Firestore)
// ==========================================
let seedingPromise: Promise<void> | null = null;
let asegurarAprobacionPromise: Promise<void> | null = null;
let asegurarProyectoPromise: Promise<void> | null = null;

// Caché en memoria de sesión para catálogos casi estáticos (evita re-lecturas entre vistas).
// Solo se guarda cuando hay datos; los errores o lecturas vacías no se congelan.
const cacheCatalogos = new Map<string, unknown>();
const cacheEnVuelo = new Map<string, Promise<unknown>>();

export function invalidarCacheCatalogos(clave?: string): void {
  if (clave) {
    cacheCatalogos.delete(clave);
    cacheEnVuelo.delete(clave);
  } else {
    cacheCatalogos.clear();
    cacheEnVuelo.clear();
  }
}

async function conCacheCatalogo<T>(
  clave: string,
  lector: () => Promise<T>,
  tieneDatos: (valor: T) => boolean
): Promise<T> {
  if (cacheCatalogos.has(clave)) {
    return cacheCatalogos.get(clave) as T;
  }
  const pendiente = cacheEnVuelo.get(clave) as Promise<T> | undefined;
  if (pendiente) return pendiente;

  const promesa = lector()
    .then((valor) => {
      if (tieneDatos(valor)) {
        cacheCatalogos.set(clave, valor);
      }
      return valor;
    })
    .finally(() => {
      cacheEnVuelo.delete(clave);
    });

  cacheEnVuelo.set(clave, promesa);
  return promesa;
}

/**
 * Inserta un registro en un catálogo solo si la consulta confirma sin errores que
 * no existe ningún documento con ese valor. Si la lectura falla (p. ej. permisos o
 * red), propaga el error en lugar de asumir ausencia y duplicar el documento.
 */
async function asegurarEntradaCatalogo(
  coleccion:
    | 'profesiones'
    | 'tipos_sistema'
    | 'roles'
    | 'estados'
    | 'modalidades'
    | 'tipos_requerimientos'
    | 'estado_proyecto'
    | 'naturaleza_proyecto',
  campo: 'nombre' | 'nombre_rol' | 'nombre_estado' | 'nombre_modalidad' | 'nombre_naturaleza',
  nombre: string
): Promise<void> {
  const q = query(collection(db, coleccion), where(campo, '==', nombre), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) {
    await addDoc(collection(db, coleccion), { [campo]: nombre });
    invalidarCacheCatalogos();
    console.log(`Catálogo ${coleccion}: añadido "${nombre}".`);
  }
}

export async function seedCatalogsIfEmpty(): Promise<void> {
  if (seedingPromise) return seedingPromise;

  seedingPromise = (async () => {
    try {
      const [profSnap, modeloSnap] = await Promise.all([
        getDocs(query(collection(db, 'profesiones'), limit(1))),
        getDocs(query(collection(db, 'modelo'), limit(1)))
      ]);
      if (!profSnap.empty || !modeloSnap.empty) return;

      console.log('Sembrando catálogos iniciales en Firestore...');

      const defaultProfesiones = [
        'Ingeniero de Software',
        'Analista de Requerimientos',
        'Diseñador UX/UI',
        'Especialista QA / Testing',
        'Scrum Master / Agile Coach',
        'DevOps Engineer'
      ];
      for (const nombre of defaultProfesiones) {
        await asegurarEntradaCatalogo('profesiones', 'nombre', nombre);
      }

      const defaultTiposSistema = [
        'Sistema Web',
        'Aplicación Móvil',
        'Sistema Embebido / IoT',
        'Software de Escritorio',
        'Microservicios / API'
      ];
      for (const nombre of defaultTiposSistema) {
        await asegurarEntradaCatalogo('tipos_sistema', 'nombre', nombre);
      }

      const defaultRoles = [
        'Líder de Equipo',
        'Analista de Requisitos',
        'Desarrollador',
        'Tester QA',
        'Product Owner'
      ];
      for (const nombre_rol of defaultRoles) {
        await asegurarEntradaCatalogo('roles', 'nombre_rol', nombre_rol);
      }

      const defaultEstados = [
        ESTADO_DEVUELTO,
        ESTADO_APROBADO,
        ESTADO_RECHAZADO,
        ESTADO_IMPLEMENTADO,
        // KAN-18: estado de espera. Nace aquí todo requerimiento nuevo y solo avanza
        // cuando el líder del equipo lo aprueba. `firestore.rules` compara este texto
        // literalmente, así que también tiene que estar en la lista blanca de
        // `match /estados`.
        ESTADO_PENDIENTE_APROBACION
      ];
      for (const nombre_estado of defaultEstados) {
        await asegurarEntradaCatalogo('estados', 'nombre_estado', nombre_estado);
      }

      const defaultModalidades = [
        'Híbrido',
        'Tradicional',
        'Generado con IA',
        // KAN-18: la marca que el botón "Generar req con IA" pone sola. Mismo
        // cuidado que el estado: el servicio la busca por este texto.
        MODALIDAD_GENERADO_IA
      ];
      for (const nombre_modalidad of defaultModalidades) {
        await asegurarEntradaCatalogo('modalidades', 'nombre_modalidad', nombre_modalidad);
      }

      const defaultTiposReq = [
        'Funcional',
        'Usabilidad',
        'Confiabilidad',
        'Rendimiento',
        'Soporte / Mantenibilidad'
      ];
      for (const nombre of defaultTiposReq) {
        await asegurarEntradaCatalogo('tipos_requerimientos', 'nombre', nombre);
      }

      const defaultModelos = [
        {
          nombre: 'EARS (Easy Approach to Requirements Syntax)',
          descripcion: 'Sintaxis estructurada basada en palabras clave para reducir la ambigüedad en especificaciones de requisitos.'
        },
        {
          nombre: 'Sistemas Embebidos y Programables',
          descripcion: 'Orientado a hardware, determinismo temporal, interfaces físicas, tolerancia a fallos y restricciones de recursos.'
        },
        {
          nombre: 'Modelo Dr. Reyes',
          descripcion: 'Enfoque de lenguaje natural estructurado: Actor + Acción + Objeto de Acción + Datos de entrada + Resultado esperado.'
        }
      ];
      const modeloIds: Record<string, string> = {};
      for (const m of defaultModelos) {
        const qModelo = query(collection(db, 'modelo'), where('nombre', '==', m.nombre), limit(1));
        const snapModelo = await getDocs(qModelo);
        if (!snapModelo.empty) {
          modeloIds[m.nombre] = snapModelo.docs[0].id;
        } else {
          const ref = await addDoc(collection(db, 'modelo'), m);
          modeloIds[m.nombre] = ref.id;
        }
      }

      // Patrones asociados a cada Modelo
      const earsId = modeloIds['EARS (Easy Approach to Requirements Syntax)'];
      const embebidosId = modeloIds['Sistemas Embebidos y Programables'];
      const reyesId = modeloIds['Modelo Dr. Reyes'];

      const asegurarPatron = async (nombre: string, promt: string, id_modelo: string) => {
        const qPatron = query(
          collection(db, 'patron'),
          where('id_modelo', '==', id_modelo),
          where('nombre', '==', nombre),
          limit(1)
        );
        const snapPatron = await getDocs(qPatron);
        if (snapPatron.empty) {
          await addDoc(collection(db, 'patron'), { nombre, promt, id_modelo });
        }
      };

      const earsPatrones: [string, string][] = [
        ['Ubiquitous', 'The <system name> shall <system response>.'],
        ['Event-Driven', 'When <trigger>, the <system name> shall <system response>.'],
        ['State-Driven', 'While <state>, the <system name> shall <system response>.'],
        ['Unwanted Behavior', 'If <undesired condition>, then the <system name> shall <system response>.'],
        ['Optional Feature', 'Where <feature is included>, the <system name> shall <system response>.'],
        ['Complex: State + Event', 'While <state>, when <trigger>, the <system name> shall <system response>.'],
        ['Complex: Optional + State + Event', 'Where <feature>, while <state>, when <trigger>, the <system name> shall <system response>.']
      ];
      for (const [nombre, promt] of earsPatrones) {
        await asegurarPatron(nombre, promt, earsId);
      }

      const embebidosPatrones: [string, string][] = [
        ['Event-Response', 'When <event>, the <system/component> shall <response>.'],
        ['State-Based', 'While <state/mode>, the <system> shall <behavior>.'],
        ['State + Event', 'While <state>, when <event>, the <system> shall <response>.'],
        ['Timing Constraint', 'When <event>, the <system> shall <response> within <time constraint>.'],
        ['Periodic Behavior', 'Every <time interval>, the <system> shall <behavior>.'],
        ['Fault Handling', 'If <fault condition>, the <system> shall <safe response>.'],
        ['Interface', 'The <system/component> shall <interface behavior>.'],
        ['Resource Constraint', 'The <system/component> shall not exceed <resource limit>.'],
        ['Startup / Initialization', 'Upon <startup condition>, the <system> shall <initialization behavior>.'],
        ['Safety Integrity', 'The <system> shall transition to <safe state> when <hazard condition>.']
      ];
      for (const [nombre, promt] of embebidosPatrones) {
        await asegurarPatron(nombre, promt, embebidosId);
      }

      await asegurarPatron(
        'Lenguaje Natural Estructurado',
        '[Actor] + [Acción] + [Objeto de Acción] + [Datos de entrada] + [Resultado esperado].',
        reyesId
      );

      for (const nombre_estado of ESTADOS_PROYECTO_INICIALES) {
        await asegurarEntradaCatalogo('estado_proyecto', 'nombre_estado', nombre_estado);
      }

      for (const nombre_naturaleza of NATURALEZAS_PROYECTO_INICIALES) {
        await asegurarEntradaCatalogo('naturaleza_proyecto', 'nombre_naturaleza', nombre_naturaleza);
      }

      console.log('Catálogos sembrados exitosamente.');
    } catch (error) {
      console.error('Error al inicializar catálogos en Firestore:', error);
    } finally {
      seedingPromise = null;
    }
  })();

  return seedingPromise;
}

/**
 * ID del documento de un catálogo cuyo campo de nombre vale `nombre`, o `null` si
 * no existe (KAN-18).
 *
 * Existe porque el flujo de aprobación necesita IDs de catálogo, y los IDs los
 * asigna Firestore: no hay constantes a las que referirse. Se busca por nombre en
 * lugar de suponerlo, para que el servicio y las reglas partan de la misma fuente:
 * el texto del documento.
 */
export async function idCatalogoPorNombre(
  coleccion: 'estados' | 'modalidades' | 'estado_proyecto' | 'naturaleza_proyecto',
  campo: 'nombre_estado' | 'nombre_modalidad' | 'nombre_naturaleza',
  nombre: string
): Promise<string | null> {
  try {
    const q = query(collection(db, coleccion), where(campo, '==', nombre), limit(1));
    const snap = await getDocs(q);
    return snap.empty ? null : snap.docs[0].id;
  } catch (e) {
    console.error(`Error buscando "${nombre}" en ${coleccion}:`, e);
    return null;
  }
}

/**
 * Siembra de forma idempotente los catálogos `estado_proyecto` y `naturaleza_proyecto`
 * en entornos que ya estaban inicializados antes de agregar estas colecciones.
 */
export async function asegurarCatalogosProyecto(): Promise<void> {
  if (seedingPromise) {
    await seedingPromise;
  }
  if (asegurarProyectoPromise) return asegurarProyectoPromise;

  asegurarProyectoPromise = (async () => {
    try {
      const entradas: Array<[
        'estado_proyecto' | 'naturaleza_proyecto',
        'nombre_estado' | 'nombre_naturaleza',
        string
      ]> = [
        ...ESTADOS_PROYECTO_INICIALES.map(
          (nombre): ['estado_proyecto', 'nombre_estado', string] => ['estado_proyecto', 'nombre_estado', nombre]
        ),
        ...NATURALEZAS_PROYECTO_INICIALES.map(
          (nombre): ['naturaleza_proyecto', 'nombre_naturaleza', string] => ['naturaleza_proyecto', 'nombre_naturaleza', nombre]
        ),
      ];

      for (const [coleccion, campo, nombre] of entradas) {
        try {
          await asegurarEntradaCatalogo(coleccion, campo, nombre);
        } catch (error) {
          console.error(`No se pudo añadir "${nombre}" a ${coleccion}:`, error);
        }
      }
    } finally {
      asegurarProyectoPromise = null;
    }
  })();

  return asegurarProyectoPromise;
}

/**
 * Añade los valores de catálogo que KAN-18 necesita, y solo si faltan.
 *
 * `seedCatalogsIfEmpty()` es todo o nada: si una sola colección ya tiene algo, no
 * siembra ninguna. Así que un entorno sembrado antes de este ticket se quedaría sin
 * 'Pendiente de aprobación' ni 'Generado con IA', y la creación de requerimientos
 * fallaría con un error de permisos que no explica la causa. Esta función cubre ese
 * caso sin tocar lo que ya existe.
 *
 * Es idempotente: preguntar por nombre antes de escribir evita duplicados si se
 * llama en cada carga, que es lo que hace quien la invoca.
 */
export async function asegurarCatalogosAprobacion(): Promise<void> {
  if (seedingPromise) {
    await seedingPromise;
  }
  if (asegurarAprobacionPromise) return asegurarAprobacionPromise;

  asegurarAprobacionPromise = (async () => {
    try {
      const pendientes: Array<['estados' | 'modalidades', 'nombre_estado' | 'nombre_modalidad', string]> = [
        ['estados', 'nombre_estado', ESTADO_PENDIENTE_APROBACION],
        ['modalidades', 'nombre_modalidad', MODALIDAD_GENERADO_IA]
      ];

      for (const [coleccion, campo, nombre] of pendientes) {
        try {
          await asegurarEntradaCatalogo(coleccion, campo, nombre);
        } catch (error) {
          // Que falle un catálogo no debe impedir entrar en la app: se avisa por
          // consola, y el error real saltará al crear un requerimiento, que sí puede
          // explicarle al usuario qué hacer.
          console.error(`No se pudo añadir "${nombre}" a ${coleccion}:`, error);
        }
      }

      await asegurarCatalogosProyecto();
    } finally {
      asegurarAprobacionPromise = null;
    }
  })();

  return asegurarAprobacionPromise;
}

// ==========================================
// CATÁLOGOS (GETTERS)
// ==========================================
export async function getProfesiones(): Promise<Profesion[]> {
  return conCacheCatalogo(
    'profesiones',
    async () => {
      try {
        const snap = await getDocs(collection(db, 'profesiones'));
        const vistos = new Set<string>();
        const unicos: Profesion[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          const nombre = (data.nombre || '').trim().toLowerCase();
          if (!nombre || vistos.has(nombre)) continue;
          vistos.add(nombre);
          unicos.push({ id: d.id, nombre: (data.nombre as string) || '' });
        }
        return unicos;
      } catch (e) {
        console.error('Error fetching profesiones:', e);
        return [];
      }
    },
    (lista) => lista.length > 0
  );
}

export async function getTiposSistema(): Promise<TipoSistema[]> {
  return conCacheCatalogo(
    'tipos_sistema',
    async () => {
      try {
        const snap = await getDocs(collection(db, 'tipos_sistema'));
        const vistos = new Set<string>();
        const unicos: TipoSistema[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          const nombre = (data.nombre || '').trim().toLowerCase();
          if (!nombre || vistos.has(nombre)) continue;
          vistos.add(nombre);
          unicos.push({ id: d.id, nombre: (data.nombre as string) || '' });
        }
        return unicos;
      } catch (e) {
        console.error('Error fetching tipos_sistema:', e);
        return [];
      }
    },
    (lista) => lista.length > 0
  );
}

export async function getRoles(): Promise<Rol[]> {
  return conCacheCatalogo(
    'roles',
    async () => {
      try {
        const snap = await getDocs(collection(db, 'roles'));
        const vistos = new Set<string>();
        const unicos: Rol[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          const nombre = (data.nombre_rol || '').trim().toLowerCase();
          if (!nombre || vistos.has(nombre)) continue;
          vistos.add(nombre);
          unicos.push({ id: d.id, nombre_rol: (data.nombre_rol as string) || '' });
        }
        return unicos;
      } catch (e) {
        console.error('Error fetching roles:', e);
        return [];
      }
    },
    (lista) => lista.length > 0
  );
}

export async function getEstados(): Promise<Estado[]> {
  return conCacheCatalogo(
    'estados',
    async () => {
      try {
        const snap = await getDocs(collection(db, 'estados'));
        const vistos = new Set<string>();
        const unicos: Estado[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          const nombre = (data.nombre_estado || '').trim().toLowerCase();
          if (!nombre || nombre === 'en revisión' || nombre === 'en revision' || vistos.has(nombre)) continue;
          vistos.add(nombre);
          unicos.push({ id: d.id, nombre_estado: (data.nombre_estado as string) || '' });
        }
        return unicos;
      } catch (e) {
        console.error('Error fetching estados:', e);
        return [];
      }
    },
    (lista) => lista.length > 0
  );
}

export async function getModalidades(): Promise<Modalidad[]> {
  return conCacheCatalogo(
    'modalidades',
    async () => {
      try {
        const snap = await getDocs(collection(db, 'modalidades'));
        const vistos = new Set<string>();
        const unicos: Modalidad[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          const nombre = (data.nombre_modalidad || '').trim().toLowerCase();
          if (!nombre || vistos.has(nombre)) continue;
          vistos.add(nombre);
          unicos.push({ id: d.id, nombre_modalidad: (data.nombre_modalidad as string) || '' });
        }
        return unicos;
      } catch (e) {
        console.error('Error fetching modalidades:', e);
        return [];
      }
    },
    (lista) => lista.length > 0
  );
}

export async function getTiposRequerimientos(): Promise<TipoRequerimiento[]> {
  return conCacheCatalogo(
    'tipos_requerimientos',
    async () => {
      try {
        const snap = await getDocs(collection(db, 'tipos_requerimientos'));
        const vistos = new Set<string>();
        const unicos: TipoRequerimiento[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          const nombre = (data.nombre || '').trim().toLowerCase();
          if (!nombre || vistos.has(nombre)) continue;
          vistos.add(nombre);
          unicos.push({ tipo_req: d.id, nombre: (data.nombre as string) || '' });
        }
        return unicos;
      } catch (e) {
        console.error('Error fetching tipos_requerimientos:', e);
        return [];
      }
    },
    (lista) => lista.length > 0
  );
}

export async function getModelos(): Promise<Modelo[]> {
  return conCacheCatalogo(
    'modelo',
    async () => {
      try {
        const snap = await getDocs(collection(db, 'modelo'));
        const vistos = new Set<string>();
        const unicos: Modelo[] = [];
        for (const d of snap.docs) {
          const data = d.data();
          const nombre = (data.nombre || '').trim().toLowerCase();
          if (!nombre || vistos.has(nombre)) continue;
          vistos.add(nombre);
          unicos.push({
            id: d.id,
            nombre: (data.nombre as string) || '',
            ...(typeof data.descripcion === 'string' ? { descripcion: data.descripcion } : {})
          });
        }
        return unicos;
      } catch (e) {
        console.error('Error fetching modelos:', e);
        return [];
      }
    },
    (lista) => lista.length > 0
  );
}

export async function getEstadosProyecto(): Promise<EstadoProyecto[]> {
  return conCacheCatalogo(
    'estado_proyecto',
    async () => {
      try {
        let snap = await getDocs(collection(db, 'estado_proyecto'));
        if (snap.empty) {
          await asegurarCatalogosProyecto();
          snap = await getDocs(collection(db, 'estado_proyecto'));
        }
        const vistos = new Set<string>();
        const unicos: EstadoProyecto[] = [];
        for (const d of snap.docs) {
          const nombre = String(d.data().nombre_estado ?? '').trim();
          const clave = nombre.toLowerCase();
          if (!clave || vistos.has(clave)) continue;
          vistos.add(clave);
          unicos.push({ id: d.id, nombre_estado: nombre });
        }
        return unicos;
      } catch (e) {
        console.error('Error fetching estado_proyecto:', e);
        return [];
      }
    },
    (lista) => lista.length > 0
  );
}

export async function getNaturalezasProyecto(): Promise<NaturalezaProyecto[]> {
  return conCacheCatalogo(
    'naturaleza_proyecto',
    async () => {
      try {
        let snap = await getDocs(collection(db, 'naturaleza_proyecto'));
        if (snap.empty) {
          await asegurarCatalogosProyecto();
          snap = await getDocs(collection(db, 'naturaleza_proyecto'));
        }
        const vistos = new Set<string>();
        const unicos: NaturalezaProyecto[] = [];
        for (const d of snap.docs) {
          const nombre = String(d.data().nombre_naturaleza ?? '').trim();
          const clave = nombre.toLowerCase();
          if (!clave || vistos.has(clave)) continue;
          vistos.add(clave);
          unicos.push({ id: d.id, nombre_naturaleza: nombre });
        }
        return unicos;
      } catch (e) {
        console.error('Error fetching naturaleza_proyecto:', e);
        return [];
      }
    },
    (lista) => lista.length > 0
  );
}

/**
 * Devuelve un mapa con todos los IDs de documentos en `modelo` apuntando a su
 * objeto `Modelo` canónico (desduplicado por nombre). Permite que cualquier ID
 * duplicado en la base de datos se resuelva al modelo correspondiente.
 */
export async function getMapaModelosCanonicos(): Promise<Map<string, Modelo>> {
  return conCacheCatalogo(
    'mapa_modelos_canonicos',
    async () => {
      try {
        const snap = await getDocs(collection(db, 'modelo'));
        const canonicosPorNombre = new Map<string, Modelo>();
        const mapaIdACanonico = new Map<string, Modelo>();

        for (const d of snap.docs) {
          const data = d.data();
          const nombre = (data.nombre || '').trim().toLowerCase();
          if (!canonicosPorNombre.has(nombre)) {
            canonicosPorNombre.set(nombre, {
              id: d.id,
              nombre: (data.nombre as string) || '',
              ...(typeof data.descripcion === 'string' ? { descripcion: data.descripcion } : {})
            });
          }
          mapaIdACanonico.set(d.id, canonicosPorNombre.get(nombre)!);
        }
        return mapaIdACanonico;
      } catch (e) {
        console.error('Error fetching mapa modelos canónicos:', e);
        return new Map();
      }
    },
    (mapa) => mapa.size > 0
  );
}
