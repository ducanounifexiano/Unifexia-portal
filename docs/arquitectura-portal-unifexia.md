# Arquitectura Técnica — Portal Institucional Oficial de Unifexia

Documento de referencia para mantenimiento y transferencia técnica a ingeniería.

## 1. Visión General y Entornos

La aplicación implementa el **Portal Institucional Oficial de Unifexia** (Soberana Orden Ducanes de Unifexia) en español (`es`) con tres entornos integrados bajo un enrutamiento unificado:

1. **Portal Público** (`/`, `/ciudadania`, `/nobleza`, `/clero`, `/gobierno`, `/leyes`, `/fuerzas-ducanes`, `/periodico`, `/informacion-institucional`, `/verificar`): Acceso abierto sin requerimiento de cuenta para lectura institucional, Periódico Institucional, Leyes y Decretos, Constitución y verificación documental cero-PII por folio y código.
2. **Mi Espacio** (`/mi-espacio/*`): Entorno privado para usuarios autenticados. Distingue explícitamente cuentas registradas (`registered_user`), solicitantes (`citizenship_applicant`), ciudadanos aprobados (`approved_citizen`), miembros institucionales (`institutional_member`) y estados restrictivos (`restricted`, `suspended`).
3. **Panel Administrativo** (`/admin/*`): Entorno protegido con RBAC granular en los 11 módulos definidos institucionalmente.

## 2. Arquitectura Full-Stack

- **Frontend:** React 19 + Vite 8 + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`).
- **Servidor HTTP (`server.ts`):** Express en el puerto `3000` (con `vite.middlewares` en desarrollo y archivos estáticos `dist` en producción).
  - `GET /api/health` — Estado de servicio.
  - `GET /api/system/capabilities` — Diagnóstico no sensible de Firebase Admin y notas de configuración externa.
  - `POST /api/auth/verify-session` — Validación criptográfica del ID Token de Firebase vía `firebase-admin` (`verifyIdToken`).
  - `POST /api/documents/generate-integrity` — Cálculo en servidor de huella `SHA-256` y código de verificación `UNX-...` al emitir documentos oficiales.
  - `POST /api/documents/validate-url` — Validación anti-SSRF para URLs institucionales externas.

## 3. Modelo de Datos en Firestore (16 Colecciones)

Definido formalmente en `firebase-blueprint.json` y validado con reglas desplegadas en `firestore.rules`:

1. `users/{uid}` — Cuenta base privada (nombre de usuario editable, avatar predefinido, bandera `legalNameVerified`, `accountCategory`, `isCitizen`, `allowedDocTiers`).
2. `admins/{uid}` — Registro RBAC (`roleLevel`: `administrator` | `super_admin`, mapa booleano por los 11 `modules`).
3. `citizens/{citizenId}` — Padrón oficial de ciudadanos aprobados (creado atómicamente mediante `writeBatch` al aprobar solicitudes de ciudadanía).
4. `publicDirectory/{entryId}` — Directorio público autorizado sin PII para Nobleza, Clero, Gobierno, ANPESJ y Fuerzas Ducanes.
5. `authorities/{authorityId}` — Autoridades institucionales (`ducano`, `viducano`, `heptaunvirato`, `anpesj`, `power_1..4`), separadas explícitamente de departamentos administrativos (`isAdministrativeDepartment: false`).
6. `institutionalStatuses/{statusId}` — Catálogo oficial de estados institucionales y niveles documentales habilitados.
7. `applications/{applicationId}` — Solicitudes y trámites con trazabilidad completa (`statusHistory`), borradores, reenvío tras solicitud de información y cancelación.
8. `documents/{documentId}` — Documentos oficiales emitidos con clasificación de acceso (`public`, `private_owner`, `citizen`, `political`, `royal`, `military`, `clergy`).
9. `documentVerifications/{folio}` — Índice público cero-PII (sin `list` público; solo `get` por folio exacto) para `/verificar` y códigos QR.
10. `documentaryOffice/{recordId}` — Libro de asientos de la Oficina Documental.
11. `lawsAndDecrees/{actId}` — Leyes, decretos, resoluciones y actos oficiales con enlace a PDF original.
12. `newsArticles/{articleId}` — CMS del Periódico Institucional.
13. `communications/{commId}` — Comunicados oficiales (`public` o `citizens`).
14. `calls/{callId}` — Convocatorias y postulaciones.
15. `auditLogs/{logId}` — Bitácora inmutable de acciones administrativas (`allow update, delete: if false`).
16. `portalConfig/{configId}` — Configuración pública no sensible (`portalConfig/public`: Constitución, Escudo oficial, Cuatro Poderes, ANPESJ, información de votación).

## 4. Reglas de Seguridad y Control RBAC

- **Superadministrador raíz inicial:** `ducanado.soberano.de.unifexia@gmail.com` (requiere `email_verified == true`).
- **Módulos RBAC:** `dashboard`, `applications`, `documents`, `calls`, `newspaper`, `communications`, `documentary_office`, `authorities`, `registry`, `statuses`, `settings`.
- Un usuario registrado en `/users` nunca obtiene ciudadanía, estatus institucional ni acceso administrativo de manera automática.

## 5. Configuración Externa Requerida en Firebase Console

1. **Proveedor Correo/Contraseña:** Activar manualmente en `Firebase Console > Authentication > Sign-in method > Email/Password`. (Google Sign-In ya está activo).
2. **Firebase Storage (`storage.rules`):** Habilitar el depósito de Firebase Storage en `Firebase Console > Storage` y desplegar las reglas contenidas en `storage.rules`. Mientras no se habilite, el portal soporta enlaces HTTPS verificados para adjuntos y PDFs.
3. **Permisos IAM de Admin SDK (opcional futuro):** En el nivel actual, el servidor Express realiza verificación de tokens (`verifyIdToken`) y generación de integridad documental sin requerir cuenta de servicio con IAM adicional. Si en el futuro se migran mutaciones administrativas al servidor Node.js, vincular la cuenta de servicio con rol `Cloud Datastore User`.
4. **Activos institucionales oficiales pendientes de carga en `Configuración y Ajustes`:**
   - Archivo oficial del Escudo de Unifexia (`coatOfArmsUrl`).
   - PDF original sin alterar de la Constitución (`constitutionUrl`).
   - Denominaciones definitivas de los Cuatro Poderes, titulares del Ducano, Viducano, 7 rectores del Heptaunvirato Nacional, ANPESJ, Nobleza, Clero y Fuerzas Ducanes.
