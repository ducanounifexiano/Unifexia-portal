# Documentación Técnica — Etapa 1: Fundamentos del Portal de Unifexia

## 1. Alcance implementado
La Etapa 1 construye exclusivamente la base técnica y estructural del **Portal Institucional Oficial de la Soberana Orden Ducanes de Unifexia**, sin incorporar módulos ficticios ni lógica adelantada de ciudadanía, administración o gestión documental:

- **Estructura modular del código fuente:** separación estricta entre componentes compartidos (`src/components/layout`), diccionario de internacionalización (`src/i18n`), capa de integración Firebase (`src/lib/firebase`), enrutador tipado (`src/lib/router.ts`), contratos de tipos (`src/types`) y los tres entornos principales (`src/environments/{public,member,admin}`).
- **Sistema de diseño institucional (`src/index.css`):** tokens semánticos en Tailwind CSS v4 (`--unifexia-canvas`, `--unifexia-surface`, `--unifexia-accent`, `--unifexia-bronze`, etc.) y emparejamiento tipográfico editorial (`Cormorant Garamond`, `Plus Jakarta Sans` e `IBM Plex Mono`). Cuando la institución proporcione su paleta hexadecimal definitiva, bastará con actualizar las variables CSS en `:root`.
- **Escudo Oficial (`src/components/layout/CoatOfArmsSlot.tsx`):** espacio estructural reservado que no inventa ni altera símbolos heráldicos; acepta la ruta `src` oficial cuando sea suministrada.
- **Internacionalización (`src/i18n/`):** español (`es`) configurado como idioma inicial mediante un diccionario centralizado y tipado, preparado para incorporar traducciones adicionales en el futuro.

## 2. Mapa de rutas de los tres entornos
- **Portal Público (`/`):**
  - `/` (`Inicio`), `/ciudadania`, `/nobleza`, `/clero`, `/gobierno`, `/leyes`, `/fuerzas-ducanes`, `/periodico`, `/informacion-institucional`.
- **Mi Espacio (`/mi-espacio`):**
  - `/mi-espacio/perfil`, `/mi-espacio/estado-institucional`, `/mi-espacio/mis-documentos`, `/mi-espacio/mis-solicitudes`, `/mi-espacio/documentos-reservados`.
- **Panel Administrativo (`/admin`):**
  - `/admin`, `/admin/solicitudes`, `/admin/documentos`, `/admin/convocatorias`, `/admin/periodico`, `/admin/comunicados`, `/admin/oficina-documental`, `/admin/autoridades`, `/admin/registro`, `/admin/estados-institucionales`, `/admin/configuracion`.

## 3. Configuración y preparación de Firebase
- **Proyecto aprovisionado:** `gen-lang-client-0747919316` con base de datos Firestore Enterprise (`ai-studio-a52a919f-92fb-4883-afa4-50a288186ae3`) declarada en `firebase-applet-config.json`.
- **Inicialización (`src/lib/firebase/config.ts`):** conecta explícitamente `getFirestore(app, firebaseConfig.firestoreDatabaseId)` y `getAuth(app)`.
- **Validación al arranque (`src/lib/firebase/FirebaseProvider.tsx`):** ejecuta `getDocFromServer(doc(db, 'test', 'connection'))` y observa `onAuthStateChanged`.
- **Esquema y reglas de seguridad (`firebase-blueprint.json` y `firestore.rules`):**
  - Las reglas aplican denegación por defecto (`match /{document=**} { allow read, write: if false; }`).
  - La colección `/users/{userId}` aísla PII al propietario verificado o administrador, y restringe `accountState` exclusivamente a `'registered_only'` para impedir autoasignación de ciudadanía o privilegios.
  - La colección `/admins/{userId}` prohíbe cualquier escritura desde cliente.
  - Validadas con `@firebase/eslint-plugin-security-rules` (`eslint.config.js`) y desplegadas en el proyecto.

## 4. Criterio para avanzar a la Etapa 2
Antes de iniciar la **Etapa 2 (Portal Público y archivo constitucional)**, se requiere:
1. Aprobación explícita de esta Etapa 1.
2. Entrega de activos oficiales (Escudo Oficial, códigos hexadecimales definitivos y archivo íntegro de la Constitución).
3. Confirmación de los contenidos oficiales y definición institucional de los Cuatro Poderes y ANPESJ.
